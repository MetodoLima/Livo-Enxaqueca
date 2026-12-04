#!/usr/bin/env python3
"""Bancada do LLM local: roda no celular o experimento de extração do Livo (modelo x prompt x
entrada, com repetições) direto no app, sem navegar pelas telas a cada execução.

É o mesmo experimento de livo_teste.py (que continua valendo e não muda), com outra forma de
disparar: em vez de preencher o formulário por toques, o script grava a fila de execuções no
app (files/bancada/fila.json, via "adb shell run-as") e abre a rota de desenvolvimento
livonative://dev/bancada. O app então, para cada execução da fila:
  1. monta a crise a partir de registro.json como o formulário faria e a converte com
     crisisToMigraineStructured (a mesma entrada que a tela envia ao modelo);
  2. chama complementFromTextOnDevice com relato.txt: carrega o modelo (initLlama), monta o
     prompt, roda a inferência com prefill completo, aplica o sanitizer e descarrega o
     contexto, inclusive em caso de falha. Nada é reaproveitado entre repetições (nem o
     contexto nem o cache KV); só os pesos continuam baixados no aparelho;
  3. aplica mergeAiResultIntoCrisis e grava relatorio_mesclado.json;
  4. grava um resultado em files/bancada/resultados/<lote>/.
Os arquivos de cada execução são os mesmos do fluxo da tela (Download/Livo/run_*/): o script
os copia para <saida>/<modelo>_<prompt>/<entrada>/, com entrada_usada/, e o consolidador de
sempre (consolidar.py) gera o CSV.

Protocolo: 5 repetições por combinação, ordem embaralhada com semente gravada em
<saida>/plano.json. Ao rodar de novo, continua de onde parou (conta as execuções já copiadas,
como livo_teste.py). Falhas vão para <saida>/falhas.log e não são refeitas na mesma rodada.

Cada celular roda a própria série: um processo por celular, com --serial (ou ANDROID_SERIAL).
A saída padrão é benchmarks/output/bancada-<número de série>/.

Uso (a partir de livo/benchmarks/scripts):
  python3 livo_teste_bancada.py --validar --modelos gemma-3-1b --prompts A.2 --entradas exemplo-01
  python3 livo_teste_bancada.py --modelos gemma-3-1b --prompts A.2 A.4 --entradas exemplo-01 \\
      --repeticoes 2 --saida ../output/piloto-bancada            # piloto
  python3 livo_teste_bancada.py --serial cd4e7074                 # série completa
  python3 livo_teste_bancada.py --status | --parar | --estimar | --gerar-csv

Requisitos: build de desenvolvimento do Livo com o JS desta versão (Metro rodando), usuário
logado, celular com depuração USB e tela desbloqueada no início. Durante a série a tela fica
ligada (svc power stayon usb; o valor anterior é devolvido no fim).
"""

from __future__ import annotations

import argparse
import json
import os
import random
import shutil
import statistics
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

import consolidar
import livo_teste as lt
from livo_teste import FalhaNoTeste, log

PACOTE = lt.PACOTE
PASTA_APP = 'files/bancada'
ROTA = 'livonative://dev/bancada'
REPETICOES = 5
INTERVALO_S = 3          # entre consultas ao celular durante a série
PULSO_MAXIMO_S = 90      # sem renovar estado.json por mais que isso, o app travou ou morreu
ESPERA_INICIO_S = 180    # para a bancada aceitar uma fila nova (inclui carregar o JS)


# ------------------------------------------------------------------------ celular

def escolher_celular(serial: str | None) -> str:
    lt.ADB = lt.caminho_adb()
    conectados = [l.split()[0] for l in lt.adb('devices').splitlines()[1:] if l.strip().endswith('device')]
    serial = serial or os.environ.get('ANDROID_SERIAL')
    if serial:
        if serial not in conectados:
            raise FalhaNoTeste(f'Celular {serial} não está conectado. Conectados: {", ".join(conectados) or "nenhum"}.')
    elif len(conectados) == 1:
        serial = conectados[0]
    else:
        raise FalhaNoTeste(f'{len(conectados)} celulares conectados; escolha um com --serial ({", ".join(conectados)}).')
    # Todo adb deste processo (inclusive o de livo_teste) passa a falar com este celular.
    os.environ['ANDROID_SERIAL'] = serial
    return serial


def checar_tela() -> None:
    if 'mWakefulness=Awake' not in lt.shell('dumpsys power'):
        lt.shell('input keyevent KEYCODE_WAKEUP')
        time.sleep(1)
    janela = lt.shell('dumpsys window')
    if 'isKeyguardShowing=true' in janela or 'mDreamingLockscreen=true' in janela:
        raise FalhaNoTeste('A tela do celular está bloqueada. Desbloqueie e rode de novo.')


def no_app(comando: str, entrada: bytes | None = None, timeout: int = 60) -> str:
    """Roda um comando de shell na pasta de dados do app (run-as; exige build depurável)."""
    return lt.adb('shell', f'run-as {PACOTE} sh -c {lt.aspas(comando)}', entrada=entrada, timeout=timeout)


def gravar_no_app(caminho: str, conteudo: dict) -> None:
    dados = json.dumps(conteudo, ensure_ascii=False).encode()
    pasta = caminho.rsplit('/', 1)[0]
    no_app(f'mkdir -p {pasta} && cat > {caminho}.tmp && mv {caminho}.tmp {caminho}', entrada=dados)


def ler_json_no_app(caminho: str) -> dict | None:
    try:
        texto = no_app(f'cat {caminho} 2>/dev/null || true')
        return json.loads(texto) if texto.strip() else None
    except (FalhaNoTeste, ValueError):
        return None


def pedir_parada() -> None:
    no_app(f'mkdir -p {PASTA_APP} && echo 1 > {PASTA_APP}/parar')


def app_rodando() -> bool:
    return bool(lt.shell(f'pidof {PACOTE} || true').strip())


def relogio_do_celular() -> float:
    return float(lt.shell('date +%s').strip())


class TelaLigada:
    """Mantém a tela ligada enquanto o cabo USB estiver conectado e devolve o valor anterior."""

    def __enter__(self):
        self.anterior = lt.shell('settings get global stay_on_while_plugged_in').strip()
        lt.shell('svc power stayon usb')
        return self

    def __exit__(self, *_):
        try:
            valor = self.anterior if self.anterior.isdigit() else '0'
            lt.shell(f'settings put global stay_on_while_plugged_in {valor}')
        except FalhaNoTeste as erro:
            log(f'Aviso: não foi possível devolver a configuração de tela ligada ({erro}).')


def abrir_dev_client(metro: str) -> None:
    """Abre o app pelo dev client já apontando para o Metro (sem tocar no launcher)."""
    if metro.startswith(('http://localhost:', 'http://127.0.0.1:')):
        porta = metro.rsplit(':', 1)[1].strip('/')
        lt.adb('reverse', f'tcp:{porta}', f'tcp:{porta}')
    url = f'exp+livo-native://expo-development-client/?url={quote(metro, safe="")}'
    lt.shell(f"am start -a android.intent.action.VIEW -d {lt.aspas(url)} {PACOTE}")


def abrir_rota(lote: str) -> None:
    lt.shell(f"am start -a android.intent.action.VIEW -d {lt.aspas(f'{ROTA}?lote={lote}')} {PACOTE}")


def esperar_bancada_aceitar(lote: str, metro: str) -> None:
    """Abre a rota até o estado mostrar o lote novo. Se o app não estiver rodando, ou se não
    responder (ex.: parado no launcher do dev client), abre pelo dev client com o Metro."""
    if not app_rodando():
        log('Abrindo o Livo pelo dev client...')
        abrir_dev_client(metro)
        time.sleep(15)
    limite = time.time() + ESPERA_INICIO_S
    proxima_abertura = 0.0
    tentativas = 0
    while time.time() < limite:
        estado = ler_json_no_app(f'{PASTA_APP}/estado.json') or {}
        if estado.get('lote') == lote and estado.get('status') != 'ocioso':
            return
        if time.time() >= proxima_abertura:
            tentativas += 1
            if tentativas == 3:
                log('A bancada não respondeu; reabrindo o app pelo dev client...')
                abrir_dev_client(metro)
                time.sleep(15)
            abrir_rota(lote)
            proxima_abertura = time.time() + 20
        time.sleep(2)
    raise FalhaNoTeste(
        'A bancada não aceitou a fila. Confira: Metro rodando com o JS desta versão (rota '
        f'{ROTA}), usuário logado e app sem bloqueio de tela.'
    )


# -------------------------------------------------------------------------- plano

def resolver_fatores(args: argparse.Namespace, saida: Path) -> dict:
    """Fatores da série: os da linha de comando ou, numa série retomada, os de plano.json."""
    anterior = consolidar.ler_json(saida / 'plano.json') or {}
    catalogo = lt.modelos_do_catalogo()
    todas = sorted(p.name for p in lt.PASTA_ENTRADAS.iterdir() if (p / 'registro.json').exists())
    fatores = {
        'modelos': args.modelos or anterior.get('modelos') or catalogo,
        'prompts': args.prompts or anterior.get('prompts') or list(lt.PROMPTS),
        'entradas': args.entradas or anterior.get('entradas') or todas,
        'repeticoes': args.repeticoes or anterior.get('repeticoes') or REPETICOES,
    }
    for chave, validos in (('modelos', catalogo), ('prompts', lt.PROMPTS), ('entradas', todas)):
        invalidos = [v for v in fatores[chave] if v not in validos]
        if invalidos:
            raise FalhaNoTeste(f'{chave} inexistentes: {", ".join(invalidos)}. Use {", ".join(validos)}.')
    divergentes = [k for k in fatores if k in anterior and anterior[k] != fatores[k]]
    if divergentes:
        raise FalhaNoTeste(
            f'{saida} já tem uma série com outros {", ".join(divergentes)} (plano.json). '
            'Use outra --saida para um plano diferente.'
        )
    return fatores


def montar_plano(fatores: dict, args: argparse.Namespace, saida: Path, celular: dict) -> tuple[list[dict], int]:
    arquivo = saida / 'plano.json'
    anterior = consolidar.ler_json(arquivo) or {}
    if args.semente is not None:
        semente = args.semente
    elif 'semente' in anterior:
        semente = anterior['semente']
    else:
        semente = random.SystemRandom().randrange(1_000_000)
    saida.mkdir(parents=True, exist_ok=True)
    arquivo.write_text(json.dumps({
        'semente': semente,
        'ferramenta': 'livo_teste_bancada.py',
        **fatores,
        'pausa_s': args.pausa,
        'dispositivo_id': celular['dispositivo_id'],
        'dispositivo_modelo': celular['dispositivo_modelo'],
        'criado_em': anterior.get('criado_em') or datetime.now().astimezone().isoformat(timespec='seconds'),
    }, indent=2, ensure_ascii=False))

    # Mesma construção e embaralhamento de livo_teste.montar_plano.
    plano = [
        {'modelo': m, 'prompt': p, 'entrada': e}
        for m in fatores['modelos'] for p in fatores['prompts'] for e in fatores['entradas']
        for _ in range(fatores['repeticoes'])
    ]
    random.Random(semente).shuffle(plano)
    return plano, semente


def pendentes_do_plano(plano: list[dict], saida: Path) -> list[dict]:
    """Retomada igual à de livo_teste.executar: pula, na ordem do plano, tantas ocorrências
    de cada combinação quantas já têm resultado copiado."""
    feitas: dict[tuple, int] = {}
    puladas: dict[tuple, int] = {}
    pendentes = []
    for combinacao in plano:
        chave = (combinacao['modelo'], combinacao['prompt'], combinacao['entrada'])
        if chave not in feitas:
            feitas[chave] = lt.execucoes_concluidas(lt.destino_da(combinacao, saida))
            puladas[chave] = 0
        if puladas[chave] < feitas[chave]:
            puladas[chave] += 1
        else:
            pendentes.append(combinacao)
    return pendentes


# ---------------------------------------------------------------- resultados

def registrados(saida: Path) -> set[tuple]:
    linhas = consolidar._linhas_jsonl(saida / 'execucoes.jsonl') + consolidar._linhas_jsonl(saida / 'falhas.log')
    return {(l['lote'], l['indice']) for l in linhas if 'lote' in l and 'indice' in l}


def lotes_enviados(saida: Path) -> list[str]:
    return [l['lote'] for l in consolidar._linhas_jsonl(saida / 'lotes.jsonl') if 'lote' in l]


def numerar(combinacao: dict, saida: Path) -> dict:
    """Repetição e tentativa como em livo_teste: repetição = concluídas + 1; tentativa =
    falhas já registradas para essa repetição + 1."""
    numerada = {k: combinacao[k] for k in ('modelo', 'prompt', 'entrada')}
    numerada['repeticao'] = lt.execucoes_concluidas(lt.destino_da(numerada, saida)) + 1
    numerada['tentativa'] = lt.tentativas_anteriores(saida, numerada) + 1
    return numerada


def segundos(valor) -> str:
    return f'{valor / 1000:.1f}' if isinstance(valor, (int, float)) else '?'


def registrar_falha(saida: Path, combinacao: dict, celular: dict, erro: str, extra: dict) -> None:
    numerada = numerar(combinacao, saida)
    lt.registrar(saida / 'falhas.log', {
        **numerada, **celular,
        'quando': datetime.now().astimezone().isoformat(timespec='seconds'),
        'erro': erro,
        'ferramenta': 'bancada',
        **extra,
    })
    log(f'  FALHA {numerada["modelo"]} + {numerada["prompt"]} + {numerada["entrada"]} '
        f'(repetição {numerada["repeticao"]}, tentativa {numerada["tentativa"]}): {erro}')


def processar_resultado(saida: Path, resultado: dict, celular: dict) -> bool:
    """Copia a execução concluída (ou registra a falha). Devolve True se concluída."""
    combinacao = {k: resultado[k] for k in ('modelo', 'prompt', 'entrada')}
    extra = {'lote': resultado['lote'], 'indice': resultado['indice']}
    if resultado.get('pasta'):
        extra['pasta_no_celular'] = f'{lt.PASTA_CELULAR}/{resultado["pasta"]}'
    if resultado['status'] != 'concluida':
        registrar_falha(saida, combinacao, celular, resultado.get('erro') or 'falha sem mensagem', extra)
        return False

    numerada = numerar(combinacao, saida)
    destino = lt.destino_da(combinacao, saida)
    local = destino / resultado['pasta']
    try:
        destino.mkdir(parents=True, exist_ok=True)
        lt.adb('pull', f'{lt.PASTA_CELULAR}/{resultado["pasta"]}', str(destino), timeout=300)
        for nome in ('relatorio_mesclado.json', 'configuracao.json', 'metricas.json'):
            if not (local / nome).exists():
                raise FalhaNoTeste(f'{nome} não está na pasta da execução.')
        configuracao = json.loads((local / 'configuracao.json').read_text())
        if (configuracao['modelo']['id'], configuracao['prompt']) != (resultado['modelo'], resultado['prompt']):
            raise FalhaNoTeste(f'configuracao.json não confere: {configuracao["modelo"]["id"]} + {configuracao["prompt"]}.')
        copia = local / 'entrada_usada'
        copia.mkdir(exist_ok=True)
        entrada = lt.PASTA_ENTRADAS / resultado['entrada']
        for nome in ('relato.txt', 'registro.json', 'registroUnificado.json'):
            if (entrada / nome).exists():
                shutil.copy(entrada / nome, copia / nome)
    except (FalhaNoTeste, OSError, ValueError, KeyError) as erro:
        if local.exists():
            shutil.rmtree(local)  # sem relatorio_mesclado, a pasta não pode contar como feita
        registrar_falha(saida, combinacao, celular, f'resultado não copiado: {erro}', extra)
        return False

    metricas = json.loads((local / 'metricas.json').read_text())
    lt.registrar(saida / 'execucoes.jsonl', {
        'pasta': local.name, **numerada, **celular,
        'inicio': resultado['inicio'], 'fim': resultado['fim'],
        'duracao_ms': resultado['duracao_ms'],
        'contexto_previo_descarregado': resultado.get('contexto_previo_descarregado'),
        'ferramenta': 'bancada',
        **extra,
    })
    log(f'  ok {numerada["modelo"]} + {numerada["prompt"]} + {numerada["entrada"]} '
        f'(repetição {numerada["repeticao"]}, tentativa {numerada["tentativa"]}) em {segundos(resultado["duracao_ms"])} s: '
        f'carga {segundos(metricas.get("tempo_carregamento_ms"))} s, prefill {segundos(metricas.get("latencia_prefill_ms"))} s, '
        f'decode {segundos(metricas.get("latencia_decode_ms"))} s')
    return True


def resultados_novos(saida: Path, lote: str) -> list[dict]:
    feitos = registrados(saida)
    nomes = no_app(f'ls {PASTA_APP}/resultados/{lote} 2>/dev/null || true').split()
    novos = []
    for nome in sorted(nomes):
        if not nome.endswith('.json') or (lote, int(nome[:-5])) in feitos:
            continue
        resultado = ler_json_no_app(f'{PASTA_APP}/resultados/{lote}/{nome}')
        if resultado:
            novos.append(resultado)
    return novos


def sincronizar(saida: Path, celular: dict) -> None:
    """Copia o que o celular terminou enquanto o script não estava acompanhando."""
    for lote in lotes_enviados(saida):
        for resultado in resultados_novos(saida, lote):
            processar_resultado(saida, resultado, celular)


# ------------------------------------------------------------------------- série

class Interrompida(FalhaNoTeste):
    pass


def enviar_fila(saida: Path, itens: list[dict], entradas: dict, pausa_s: float,
                salvar_entrada: bool = False) -> tuple[str, list[dict]]:
    lote = datetime.now().strftime('%Y%m%dT%H%M%S')
    execucoes = []
    for indice, item in enumerate(itens):
        registro, relato = entradas[item['entrada']]
        execucao = {
            'indice': indice, 'modelo': item['modelo'], 'prompt': item['prompt'], 'entrada': item['entrada'],
            'registro': registro,
            # O mesmo texto que livo_teste.escrever_relato cola no campo (espaços simples).
            'relato': ' '.join(relato.split()),
        }
        if 'conferencia_estruturada' in item:
            execucao['conferencia_estruturada'] = item['conferencia_estruturada']
        execucoes.append(execucao)
    no_app(f'rm -f {PASTA_APP}/parar')
    gravar_no_app(f'{PASTA_APP}/fila.json', {
        'versao': 1, 'lote': lote, 'serie': str(saida), 'pausa_ms': int(pausa_s * 1000),
        'salvar_entrada': salvar_entrada, 'execucoes': execucoes,
    })
    lt.registrar(saida / 'lotes.jsonl', {
        'lote': lote, 'total': len(execucoes),
        'criado_em': datetime.now().astimezone().isoformat(timespec='seconds'),
    })
    return lote, execucoes


def parar_bancada_em_curso(saida: Path, celular: dict, timeout: int) -> None:
    """Se o celular ainda roda uma fila (ex.: de uma rodada interrompida), pede a parada,
    espera a execução em curso terminar e copia o que ficou pronto."""
    estado = ler_json_no_app(f'{PASTA_APP}/estado.json') or {}
    if estado.get('status') not in ('preparando', 'executando', 'pausa') or not app_rodando():
        return
    fila = ler_json_no_app(f'{PASTA_APP}/fila.json') or {}
    if fila.get('serie') and fila['serie'] != str(saida):
        raise FalhaNoTeste(f'O celular está rodando outra série ({fila["serie"]}). Pare-a com --parar ou espere.')
    log('A bancada ainda está rodando uma fila anterior: pedindo a parada depois da execução em curso...')
    pedir_parada()
    limite = time.time() + timeout
    while time.time() < limite:
        estado = ler_json_no_app(f'{PASTA_APP}/estado.json') or {}
        if estado.get('status') not in ('preparando', 'executando', 'pausa'):
            return
        if relogio_do_celular() - estado.get('atualizado_em_ms', 0) / 1000 > PULSO_MAXIMO_S:
            break
        time.sleep(INTERVALO_S)
    log('A fila anterior não parou a tempo; encerrando o app.')
    lt.shell(f'am force-stop {PACOTE}')


def acompanhar(saida: Path, lote: str, execucoes: list[dict], celular: dict, args) -> tuple[str, int | None]:
    """Acompanha o lote até terminar. Devolve (motivo, índice em curso se o app travou)."""
    total = len(execucoes)
    falhas_seguidas = 0
    parada_pedida = False
    ultima_fase = ''
    while True:
        for resultado in resultados_novos(saida, lote):
            log(f'[{resultado["indice"] + 1}/{total}]')
            if processar_resultado(saida, resultado, celular):
                falhas_seguidas = 0
            else:
                falhas_seguidas += 1
        if falhas_seguidas >= args.max_falhas_seguidas and not parada_pedida:
            log(f'{falhas_seguidas} falhas seguidas: pedindo a parada da bancada.')
            pedir_parada()
            parada_pedida = True

        estado = ler_json_no_app(f'{PASTA_APP}/estado.json') or {}
        status = estado.get('status')
        if estado.get('lote') == lote and status in ('concluido', 'parado', 'erro'):
            for resultado in resultados_novos(saida, lote):
                processar_resultado(saida, resultado, celular)
            if status == 'erro':
                raise FalhaNoTeste(f'A bancada parou com erro: {estado.get("mensagem")}')
            return ('falhas_seguidas' if parada_pedida else status), None

        fase = estado.get('fase') or ''
        if fase.startswith('baixando') and fase != ultima_fase:
            log(f'  {fase}')
        ultima_fase = fase
        agora = relogio_do_celular()
        indice = estado.get('indice')
        if not app_rodando():
            return 'app encerrado durante a execução', indice
        if agora - estado.get('atualizado_em_ms', 0) / 1000 > PULSO_MAXIMO_S:
            return f'app sem resposta por mais de {PULSO_MAXIMO_S} s', indice
        inicio = estado.get('inicio_execucao_ms')
        if status == 'executando' and inicio and agora - inicio / 1000 > args.timeout:
            return f'execução passou de {args.timeout} s', indice
        time.sleep(INTERVALO_S)



def rodar_itens(saida: Path, itens: list[dict], entradas: dict, celular: dict, args,
                salvar_entrada: bool = False) -> None:
    """Envia os itens ao app e acompanha até o fim. Se o app travar ou morrer, registra a
    falha da execução em curso, reabre o app e segue com o restante."""
    restantes = itens
    while restantes:
        lote, execucoes = enviar_fila(saida, restantes, entradas, args.pausa, salvar_entrada)
        log(f'Lote {lote}: {len(execucoes)} execução(ões) enviada(s) ao app.')
        try:
            esperar_bancada_aceitar(lote, args.metro)
            motivo, travada = acompanhar(saida, lote, execucoes, celular, args)
        except KeyboardInterrupt:
            pedir_parada()
            raise Interrompida(
                'Interrompido: o celular termina a execução em curso e para. '
                'Rode de novo para copiar o que ficou pronto e continuar.'
            )
        if motivo in ('concluido', 'parado', 'falhas_seguidas'):
            if motivo == 'falhas_seguidas':
                raise FalhaNoTeste(f'{args.max_falhas_seguidas} falhas seguidas; série interrompida. Rode de novo para retomar.')
            if motivo == 'parado':
                log('A bancada parou a pedido (arquivo "parar").')
            return
        log(f'Problema na execução #{travada}: {motivo}. Encerrando o app e seguindo com o restante.')
        if travada is None:  # morreu fora de uma execução (ex.: no download): não insiste
            lt.shell(f'am force-stop {PACOTE}')
            raise FalhaNoTeste(f'A bancada parou fora de uma execução: {motivo}. Rode de novo para retomar.')
        lt.shell(f'am force-stop {PACOTE}')
        time.sleep(2)
        sincronizar(saida, celular)
        feitos = {i for (l, i) in registrados(saida) if l == lote}
        if travada is not None and travada not in feitos:
            registrar_falha(saida, restantes[travada], celular, motivo, {'lote': lote, 'indice': travada})
            feitos.add(travada)
        # Os índices do lote são as posições em "restantes".
        restantes = [item for indice, item in enumerate(restantes) if indice not in feitos]


def executar_serie(args: argparse.Namespace) -> int:
    serial = escolher_celular(args.serial)
    celular = lt.dados_do_celular()
    saida = Path(args.saida).resolve() if args.saida else lt.SAIDA_PADRAO / f'bancada-{serial}'
    fatores = resolver_fatores(args, saida)
    plano, semente = montar_plano(fatores, args, saida, celular)
    entradas = {e: lt.carregar_entrada(lt.PASTA_ENTRADAS / e) for e in fatores['entradas']}
    log(f'Celular {celular["dispositivo_modelo"]} ({serial}); saída {saida}.')

    try:
        with TelaLigada():
            checar_tela()
            parar_bancada_em_curso(saida, celular, args.timeout)
            sincronizar(saida, celular)
            pendentes = pendentes_do_plano(plano, saida)
            log(f'Plano: {len(plano)} execuções (semente {semente}); já feitas {len(plano) - len(pendentes)}; '
                f'faltam {len(pendentes)}.')
            if pendentes:
                rodar_itens(saida, pendentes, entradas, celular, args)
                faltam = len(pendentes_do_plano(plano, saida))
                log(f'Rodada encerrada; faltam {faltam} execução(ões) do plano'
                    + (' (falhas ficam para a próxima rodada).' if faltam else '.'))
    except Interrompida as aviso:
        log(str(aviso))
        return 130
    finally:
        lt.gerar_csv(lt.raiz_do_csv(saida))
        imprimir_estimativa(saida)
    return 0


# --------------------------------------------------------------------- estimativa

def imprimir_estimativa(saida: Path) -> None:
    plano = consolidar.ler_json(saida / 'plano.json') or {}
    execucoes = [e for e in consolidar._linhas_jsonl(saida / 'execucoes.jsonl') if e.get('duracao_ms')]
    if not execucoes:
        return
    por_modelo: dict[str, list[float]] = {}
    for e in execucoes:
        por_modelo.setdefault(e['modelo'], []).append(e['duracao_ms'] / 1000)
    catalogo = lt.modelos_do_catalogo()
    n_entradas = len([p for p in lt.PASTA_ENTRADAS.iterdir() if (p / 'registro.json').exists()])
    por_modelo_completo = len(lt.PROMPTS) * n_entradas * REPETICOES
    pausa = plano.get('pausa_s') or 0
    linhas = []
    total = 0.0
    for modelo in catalogo:
        tempos = por_modelo.get(modelo)
        if not tempos:
            linhas.append(f'  {modelo}: sem execuções ainda')
            continue
        mediana = statistics.median(tempos)
        total += (mediana + pausa) * por_modelo_completo
        linhas.append(f'  {modelo}: mediana {mediana:.0f} s por execução ({len(tempos)} medidas)')
    faltando = [m for m in catalogo if m not in por_modelo]
    log('Tempo por execução no app (carga + inferência + mesclagem + gravação):')
    for linha in linhas:
        print(linha, flush=True)
    completo = len(catalogo) * por_modelo_completo
    aviso = f' (sem dados de {", ".join(faltando)}: estimativa parcial)' if faltando else ''
    log(f'Estimativa para a série completa ({completo} execuções = {len(catalogo)} modelos x {len(lt.PROMPTS)} prompts '
        f'x {n_entradas} entradas x {REPETICOES}): {total / 3600:.1f} h por celular{aviso}.')


# ----------------------------------------------------------------------- validação

def comparar(a, b) -> bool:
    return a is not None and a == b


def sem_horarios(registro: dict | None) -> dict | None:
    return {k: v for k, v in registro.items() if k not in ('startTime', 'endTime')} if registro else None


def validar(args: argparse.Namespace) -> int:
    """Uma execução pelo fluxo da tela (livo_teste.py) e uma pela bancada, com o mesmo modelo,
    prompt e entrada; as duas gravam a entrada do modelo (salvar_entrada). Compara entrada e
    mesclagem e mostra o tempo de cada fluxo."""
    if not (args.modelos and args.prompts and args.entradas) or \
            len(args.modelos) != 1 or len(args.prompts) != 1 or len(args.entradas) != 1:
        raise FalhaNoTeste('--validar precisa de exatamente um --modelos, um --prompts e uma --entradas.')
    serial = escolher_celular(args.serial)
    celular = lt.dados_do_celular()
    saida = Path(args.saida).resolve() if args.saida else lt.SAIDA_PADRAO / f'validacao-bancada-{serial}'
    combinacao = {'modelo': args.modelos[0], 'prompt': args.prompts[0], 'entrada': args.entradas[0]}
    if combinacao['modelo'] not in lt.modelos_do_catalogo() or combinacao['prompt'] not in lt.PROMPTS:
        raise FalhaNoTeste('Modelo ou prompt fora do catálogo.')
    registro, relato = lt.carregar_entrada(lt.PASTA_ENTRADAS / combinacao['entrada'])
    saida_tela, saida_bancada = saida / 'fluxo_atual', saida / 'bancada'
    for pasta in (saida_tela, saida_bancada):
        pasta.mkdir(parents=True, exist_ok=True)
        (pasta / 'plano.json').write_text(json.dumps({'semente': None, 'validacao': True}, indent=2))

    # 1. Fluxo da tela, com as funções de livo_teste.py. A única diferença é "salvar_entrada"
    #    no experimento.json, para o app gravar também a entrada do modelo.
    def enviar_experimento_com_entrada(modelo: str, prompt: str) -> None:
        experimento = {
            'id': f'{modelo}_{prompt}', 'prompt': prompt, 'modelo': modelo, 'salvar_entrada': True,
            'ultimo_uso': int(lt.shell('date +%s').strip()) * 1000,
        }
        lt.adb('shell', f"run-as {PACOTE} sh -c 'cat > files/experimento.json'",
               entrada=json.dumps(experimento, ensure_ascii=False).encode())
    lt.enviar_experimento = enviar_experimento_com_entrada

    with TelaLigada():
        checar_tela()
        parar_bancada_em_curso(saida_bancada, celular, args.timeout)
        lt.checar_metro()
        if app_rodando():
            # Se o app estiver na tela da bancada, volta para a aba Crise, onde livo_teste começa.
            lt.shell(f"am start -a android.intent.action.VIEW -d 'livonative://crisis' {PACOTE}")
            time.sleep(2)
        area = lt.preparar_yadb()
        try:
            numerada = {**numerar(combinacao, saida_tela), **celular}
            log(f'=== Fluxo da tela (livo_teste.py): {combinacao["modelo"]} + {combinacao["prompt"]} + {combinacao["entrada"]}')
            inicio = time.time()
            local_tela = lt.executar_combinacao(numerada, registro, relato, saida_tela,
                                                args.finalizar_crise_aberta, args.timeout, None)
            tempo_tela = time.time() - inicio
        finally:
            lt.restaurar_area_de_transferencia(area)
            lt.remover_experimento()

        # 2. Bancada, com a saída sanitizada do fluxo da tela para conferir a mesclagem.
        log('=== Bancada: mesma combinação')
        item = {**combinacao,
                'conferencia_estruturada': json.loads((local_tela / 'saida_sanitizada.json').read_text())}
        inicio = time.time()
        rodar_itens(saida_bancada, [item], {combinacao['entrada']: (registro, relato)}, celular, args,
                    salvar_entrada=True)
        tempo_bancada = time.time() - inicio
    pastas = sorted(lt.destino_da(combinacao, saida_bancada).glob('run_*/relatorio_mesclado.json'))
    if not pastas:
        raise FalhaNoTeste('A execução da bancada não terminou; veja falhas.log em ' + str(saida_bancada))
    local_bancada = pastas[-1].parent

    # 3. Comparação.
    def ler(pasta: Path, nome: str):
        caminho = pasta / nome
        if nome.endswith('.json'):
            return consolidar.ler_json(caminho)
        return caminho.read_text() if caminho.exists() else None

    conferencias = {
        'configuracao_igual': comparar(ler(local_tela, 'configuracao.json'), ler(local_bancada, 'configuracao.json')),
        'registro_enviado_igual': comparar(ler(local_tela, 'relatorio_preenchido.json'),
                                           ler(local_bancada, 'relatorio_preenchido.json')),
        'relato_enviado_igual': comparar(ler(local_tela, 'texto_digitado.txt'), ler(local_bancada, 'texto_digitado.txt')),
        'entrada_do_modelo_igual': comparar(ler(local_tela, 'entrada_modelo.json'), ler(local_bancada, 'entrada_modelo.json')),
        # A bancada aplicou sua crise + mergeAiResultIntoCrisis à saída sanitizada da tela.
        'mesclagem_igual': comparar(sem_horarios(ler(local_tela, 'relatorio_mesclado.json')),
                                    sem_horarios(ler(local_bancada, 'conferencia_mesclagem.json'))),
    }

    def resumo(pasta: Path) -> dict:
        metricas = ler(pasta, 'metricas.json') or {}
        fase = ((metricas.get('recursos') or {}).get('fases') or {}).get('inferencia') or {}
        bruta = consolidar.arquivo_resposta_bruta(pasta, ler(pasta, 'configuracao.json'))
        return {
            'pasta': str(pasta),
            'json_valido': consolidar.json_valido(bruta.read_text()) if bruta else None,
            'tempo_carregamento_ms': metricas.get('tempo_carregamento_ms'),
            'latencia_prefill_ms': metricas.get('latencia_prefill_ms'),
            'latencia_decode_ms': metricas.get('latencia_decode_ms'),
            'tokens_prefill': (metricas.get('timings') or {}).get('prompt_n'),
            'tokens_gerados': metricas.get('tokens_predicted'),
            'vazao_tokens_por_segundo': metricas.get('vazao_tokens_por_segundo'),
            'rodou_em_gpu': (metricas.get('backend') or {}).get('gpu'),
            'pico_ram_mb': fase.get('pico_ram_mb'),
            'temperatura_cpu_max_c': fase.get('temperatura_cpu_max_c'),
        }

    relatorio = {
        'combinacao': combinacao,
        'dispositivo': celular,
        'conferencias': conferencias,
        'fluxo_atual': {**resumo(local_tela), 'tempo_total_s': round(tempo_tela, 1)},
        'bancada': {**resumo(local_bancada), 'tempo_total_s': round(tempo_bancada, 1)},
    }
    (saida / 'validacao.json').write_text(json.dumps(relatorio, indent=2, ensure_ascii=False))
    log('Validação:')
    for chave, valor in conferencias.items():
        print(f'  {chave}: {"ok" if valor else "DIFERENTE"}', flush=True)
    for nome in ('fluxo_atual', 'bancada'):
        r = relatorio[nome]
        print(f'  {nome}: {r["tempo_total_s"]:.0f} s no total; carga {segundos(r["tempo_carregamento_ms"])} s, '
              f'prefill {segundos(r["latencia_prefill_ms"])} s ({r["tokens_prefill"]} tokens), '
              f'decode {segundos(r["latencia_decode_ms"])} s; json_valido {r["json_valido"]}', flush=True)
    log(f'Relatório em {saida / "validacao.json"}')
    lt.gerar_csv(lt.raiz_do_csv(saida_bancada))
    return 0 if all(conferencias.values()) else 1


# -------------------------------------------------------------------------- main

def status(args: argparse.Namespace) -> int:
    escolher_celular(args.serial)
    estado = ler_json_no_app(f'{PASTA_APP}/estado.json')
    if not estado:
        log('A bancada ainda não rodou neste celular.')
        return 0
    idade = relogio_do_celular() - estado.get('atualizado_em_ms', 0) / 1000
    print(json.dumps({**estado, 'segundos_desde_a_ultima_atualizacao': round(idade)}, indent=2, ensure_ascii=False))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--modelos', nargs='+', help='Ids do catálogo (padrão: todos, ou os do plano.json da série).')
    parser.add_argument('--prompts', nargs='+', help='A.2, A.3 e/ou A.4 (padrão: os três).')
    parser.add_argument('--entradas', nargs='+', help='Pastas de benchmarks/entradas (padrão: todas).')
    parser.add_argument('--repeticoes', type=int, help=f'Repetições de cada combinação (padrão: {REPETICOES}).')
    parser.add_argument('--semente', type=int, help='Semente da ordem (padrão: a do plano.json ou uma nova).')
    parser.add_argument('--saida', help='Pasta da série (padrão: benchmarks/output/bancada-<serial>).')
    parser.add_argument('--serial', help='Número de série do celular (adb devices); obrigatório com mais de um.')
    parser.add_argument('--metro', default='http://localhost:8081',
                        help='Metro usado se o app precisar ser aberto (padrão: http://localhost:8081).')
    parser.add_argument('--pausa', type=float, default=0,
                        help='Segundos de espera entre execuções no app (padrão: 0); fica no plano.json.')
    parser.add_argument('--timeout', type=int, default=1800,
                        help='Tempo máximo de uma execução, em segundos (padrão: 1800).')
    parser.add_argument('--max-falhas-seguidas', type=int, default=3,
                        help='Para a série depois de tantas falhas seguidas (padrão: 3).')
    parser.add_argument('--finalizar-crise-aberta', action='store_true',
                        help='Só em --validar: finaliza uma crise em andamento antes do fluxo da tela.')
    acoes = parser.add_mutually_exclusive_group()
    acoes.add_argument('--validar', action='store_true',
                       help='Roda a mesma combinação pela tela e pela bancada e compara entrada e mesclagem.')
    acoes.add_argument('--status', action='store_true', help='Mostra o estado da bancada no celular.')
    acoes.add_argument('--parar', action='store_true', help='Pede à bancada que pare depois da execução em curso.')
    acoes.add_argument('--estimar', action='store_true', help='Estima o tempo da série completa a partir de --saida.')
    acoes.add_argument('--gerar-csv', action='store_true', help='Só regenera resultados.csv a partir de --saida.')
    args = parser.parse_args()
    try:
        if args.gerar_csv:
            log(f'CSV consolidado: {consolidar.gerar_csv(Path(args.saida or lt.SAIDA_PADRAO))}')
            return 0
        if args.estimar:
            if not args.saida:
                raise FalhaNoTeste('--estimar precisa de --saida.')
            imprimir_estimativa(Path(args.saida).resolve())
            return 0
        if args.status:
            return status(args)
        if args.parar:
            escolher_celular(args.serial)
            pedir_parada()
            log('Parada pedida: a bancada para depois da execução em curso.')
            return 0
        if args.validar:
            return validar(args)
        return executar_serie(args)
    except FalhaNoTeste as erro:
        log(f'FALHA: {erro}')
        return 1
    except subprocess.TimeoutExpired as erro:
        log(f'FALHA: comando adb sem resposta ({erro}).')
        return 1


if __name__ == '__main__':
    sys.exit(main())
