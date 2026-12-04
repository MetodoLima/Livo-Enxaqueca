#!/usr/bin/env python3
"""Roda no celular o experimento de extração do Livo: fatorial completo modelo x prompt x
entrada, com repetições (seção 5 do documento de avaliação), via adb.

Fatores, todos com padrão "tudo":
  --modelos     modelos do catálogo do app (livo/services/onDeviceModels.ts)
  --prompts     A.2, A.3 e A.4 (livo/services/extractionPrompts.ts)
  --entradas    pastas de benchmarks/entradas/ (relato.txt, registro.json, registroUnificado.json)
  --repeticoes  7

A ordem das execuções é embaralhada com uma semente guardada em output/plano.json. Ao
rodar de novo, o script pula o que já tem resultado em output/ e executa só o que falta.

Em cada execução:
  1. garante o Livo aberto;
  2. envia ao app o modelo e o prompt da combinação (files/experimento.json); os parâmetros
     vêm do catálogo do app (Tabela 5). O app descarta esse arquivo depois de 5 minutos sem
     uso e volta ao padrão;
  3. cria uma crise e preenche o formulário a partir de registro.json;
  4. toca em "Adicionar mais detalhes" com a IA local ligada e cola relato.txt;
  5. toca em "Analisar" e espera a análise terminar;
  6. finaliza a crise;
  7. copia a pasta da execução (Download/Livo/run_*) para
     output/<modelo>_<prompt>/<entrada>/.

Uso (a partir de livo/):
  python3 benchmarks/scripts/livo_teste.py
  python3 benchmarks/scripts/livo_teste.py --modelos gemma-3-1b --prompts A.3 \\
      --entradas exemplo-01 --repeticoes 1

Requisitos: celular com depuração USB, tela desbloqueada, build de desenvolvimento do
Livo instalado e o Metro rodando (npm start em livo/) na porta 8081.

O texto (relato e medicamentos personalizados) é colado com o YADB (v1.1.3,
https://github.com/ysbing/YADB, LGPL-3.0), baixado da release na primeira execução para
scripts/ferramentas/yadb (fora do Git) e conferido pelo SHA-256. Ele grava o texto na área de
transferência do celular e envia Ctrl+V. Assim os acentos passam e nenhuma tecla R chega
ao app (duas teclas R seguidas recarregam o app no modo de desenvolvimento). O conteúdo
anterior da área de transferência é guardado no início e devolvido no fim.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import shutil
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

PACOTE = 'com.anonymous.livonative'
PASTA_CELULAR = '/sdcard/Download/Livo'
RAIZ_BENCHMARKS = Path(__file__).resolve().parent.parent
SAIDA_PADRAO = RAIZ_BENCHMARKS / 'output'
YADB_LOCAL = Path(__file__).resolve().parent / 'ferramentas' / 'yadb'
YADB_URL = 'https://github.com/ysbing/YADB/releases/download/v1.1.3/yadb'
YADB_SHA256 = '5274791fd4d915f39621806382980534ddfdb2bff961037fb9ffeac0ee00d3c6'  # release v1.1.3
YADB_CELULAR = '/data/local/tmp/yadb'
YADB = f'app_process -Djava.class.path={YADB_CELULAR} /data/local/tmp com.ysbing.yadb.Main'

# Rótulos do formulário, iguais a LOCATIONS, SIDES, SYMPTOMS e MEDICATIONS em livo/types/crisis.ts.
LOCAIS = {
    'frontal': 'Frontal',
    'temporal': 'Temporal',
    'occipital': 'Nuca',
    'atras_olhos': 'Atrás dos olhos',
    'difusa': 'Difusa',
}
LADOS = {'esquerdo': 'Esquerdo', 'direito': 'Direito', 'bilateral': 'Ambos os lados'}
SINTOMAS = {
    'nausea': 'Náusea',
    'fotofobia': 'Luz incomoda',
    'fonofobia': 'Som incomoda',
    'tontura': 'Tontura',
    'aura': 'Aura visual',
    'vomito': 'Vômito',
}
MEDICAMENTOS = {
    'sumatriptano': 'Sumatriptano',
    'dipirona': 'Dipirona',
    'paracetamol': 'Paracetamol',
    'ibuprofeno': 'Ibuprofeno',
    'naproxeno': 'Naproxeno',
    'nimesulida': 'Nimesulida',
}
PROMPTS = ('A.2', 'A.3', 'A.4')


class FalhaNoTeste(Exception):
    pass


def log(mensagem: str) -> None:
    print(f'[{datetime.now():%H:%M:%S}] {mensagem}', flush=True)


# ---------------------------------------------------------------------------- adb

def caminho_adb() -> str:
    adb = shutil.which('adb')
    if adb:
        return adb
    sdk = Path.home() / 'Android/Sdk/platform-tools/adb'
    if sdk.exists():
        return str(sdk)
    raise FalhaNoTeste('adb não encontrado. Instale o Android SDK platform-tools ou coloque o adb no PATH.')


ADB = ''


def adb(*args: str, entrada: bytes | None = None, timeout: int = 120) -> str:
    resultado = subprocess.run(
        [ADB, *args], input=entrada, capture_output=True, timeout=timeout,
    )
    if resultado.returncode != 0:
        erro = resultado.stderr.decode(errors='replace').strip()
        raise FalhaNoTeste(f'adb {" ".join(args)} falhou: {erro}')
    return resultado.stdout.decode(errors='replace')


def shell(comando: str, timeout: int = 120) -> str:
    return adb('shell', comando, timeout=timeout)


# ----------------------------------------------------------------------------- UI

@dataclass
class No:
    texto: str
    descricao: str
    x1: int
    y1: int
    x2: int
    y2: int
    marcado: bool
    focado: bool

    @property
    def centro(self) -> tuple[int, int]:
        return (self.x1 + self.x2) // 2, (self.y1 + self.y2) // 2


def ler_tela() -> list[No]:
    """Lê a árvore de acessibilidade da tela atual (uiautomator dump)."""
    for _ in range(4):
        saida = shell('uiautomator dump /sdcard/livo_ui.xml')
        if 'dumped' in saida:
            xml = adb('exec-out', 'cat', '/sdcard/livo_ui.xml')
            nos = []
            for elemento in ET.fromstring(xml).iter('node'):
                numeros = [int(n) for n in re.findall(r'\d+', elemento.get('bounds', ''))]
                if len(numeros) != 4:
                    continue
                nos.append(No(
                    texto=elemento.get('text', ''),
                    descricao=elemento.get('content-desc', ''),
                    x1=numeros[0], y1=numeros[1], x2=numeros[2], y2=numeros[3],
                    marcado=elemento.get('checked') == 'true',
                    focado=elemento.get('focused') == 'true',
                ))
            return nos
        time.sleep(1)
    raise FalhaNoTeste('Não foi possível ler a tela (uiautomator dump).')


def achar(nos: list[No], rotulo: str, prefixo: bool = False) -> No | None:
    """Procura pela descrição de acessibilidade primeiro e depois pelo texto."""
    def casa(valor: str) -> bool:
        return valor.startswith(rotulo) if prefixo else valor == rotulo
    for campo in ('descricao', 'texto'):
        for no in nos:
            if casa(getattr(no, campo)) and no.x2 > no.x1 and no.y2 > no.y1:
                return no
    return None


def tocar(no: No) -> None:
    x, y = no.centro
    shell(f'input tap {x} {y}')


def rolar(nos: list[No], para_baixo: bool = True) -> None:
    raiz = max(nos, key=lambda n: (n.x2 - n.x1) * (n.y2 - n.y1))
    x = (raiz.x1 + raiz.x2) // 2
    alto, baixo = raiz.y1 + (raiz.y2 - raiz.y1) * 3 // 10, raiz.y1 + (raiz.y2 - raiz.y1) * 7 // 10
    inicio, fim = (baixo, alto) if para_baixo else (alto, baixo)
    shell(f'input swipe {x} {inicio} {x} {fim} 400')
    time.sleep(1)


# Altura mínima para considerar visível um elemento achado com rolagem: perto da barra de
# abas, um botão pode aparecer na árvore com só alguns pixels, e o toque não o aciona.
ALTURA_VISIVEL = 60


def esperar(rotulo: str, timeout: float = 20, prefixo: bool = False, rolando: bool = False) -> No:
    limite = time.time() + timeout
    rolagens = 0
    while True:
        nos = ler_tela()
        no = achar(nos, rotulo, prefixo)
        if no and (not rolando or no.y2 - no.y1 >= ALTURA_VISIVEL):
            return no
        if time.time() > limite:
            raise FalhaNoTeste(f'Elemento "{rotulo}" não apareceu na tela.')
        if rolando and rolagens < 6:
            rolar(nos)
            rolagens += 1
        else:
            time.sleep(1)


def esperar_sumir(rotulo: str, timeout: float = 30) -> None:
    limite = time.time() + timeout
    while achar(ler_tela(), rotulo):
        if time.time() > limite:
            raise FalhaNoTeste(f'Elemento "{rotulo}" continua na tela.')
        time.sleep(1)


def tocar_rotulo(rotulo: str, timeout: float = 20, rolando: bool = False) -> None:
    tocar(esperar(rotulo, timeout=timeout, rolando=rolando))
    time.sleep(1)


def aspas(texto: str) -> str:
    """Protege o texto para o shell do celular."""
    return "'" + texto.replace("'", "'\\''") + "'"


def yadb(*args: str) -> str:
    return shell(' '.join([YADB, *(aspas(a) for a in args)]))


def preparar_yadb() -> str:
    """Envia o YADB ao celular e devolve o conteúdo atual da área de transferência."""
    if not YADB_LOCAL.exists():
        log('Baixando o YADB v1.1.3...')
        YADB_LOCAL.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(YADB_URL, timeout=60) as resposta:
            YADB_LOCAL.write_bytes(resposta.read())
    if hashlib.sha256(YADB_LOCAL.read_bytes()).hexdigest() != YADB_SHA256:
        YADB_LOCAL.unlink()
        raise FalhaNoTeste('O YADB baixado não confere com o SHA-256 da release v1.1.3; o arquivo foi apagado.')
    adb('push', str(YADB_LOCAL), YADB_CELULAR)
    return yadb('-readClipboard').rstrip('\n')


def restaurar_area_de_transferencia(conteudo: str) -> None:
    try:
        yadb('-writeClipboard', '' if conteudo == 'null' else conteudo)
    except FalhaNoTeste as erro:
        log(f'Aviso: não foi possível devolver a área de transferência ({erro}).')


def digitar(texto: str) -> None:
    """Cola o texto no campo focado (área de transferência + Ctrl+V, via YADB)."""
    saida = yadb('-keyboard', texto)
    if 'Copy text:true' not in saida:
        raise FalhaNoTeste(f'O YADB não conseguiu colar o texto: {saida.strip()}')
    time.sleep(0.5)


# ------------------------------------------------------------------- preparação

def checar_metro() -> None:
    try:
        with urllib.request.urlopen('http://localhost:8081/status', timeout=5) as resposta:
            if b'running' not in resposta.read():
                raise OSError
    except OSError:
        raise FalhaNoTeste('O Metro não está rodando na porta 8081. Rode "npm start" em livo/.')
    adb('reverse', 'tcp:8081', 'tcp:8081')


def checar_celular() -> None:
    dispositivos = [l for l in adb('devices').splitlines()[1:] if l.strip().endswith('device')]
    if len(dispositivos) != 1:
        raise FalhaNoTeste(f'É preciso exatamente um celular conectado; encontrados: {len(dispositivos)}.')
    if 'mWakefulness=Awake' not in shell('dumpsys power'):
        shell('input keyevent KEYCODE_WAKEUP')
        time.sleep(1)
    janela = shell('dumpsys window')
    if 'isKeyguardShowing=true' in janela or 'mDreamingLockscreen=true' in janela:
        raise FalhaNoTeste('A tela do celular está bloqueada. Desbloqueie e rode de novo.')


def app_em_primeiro_plano() -> bool:
    foco = [l for l in shell('dumpsys window').splitlines() if 'mCurrentFocus' in l]
    return any(PACOTE in l for l in foco)


def abrir_app() -> None:
    """Garante o Livo aberto na interface do app (e não no launcher de desenvolvimento)."""
    # pidof sai com erro quando o app não está rodando; o || true trata isso como vazio.
    if shell(f'pidof {PACOTE} || true').strip() and app_em_primeiro_plano():
        log('Livo já está aberto.')
    else:
        log('Abrindo o Livo...')
        shell(f'am start -n {PACOTE}/.MainActivity')
    limite = time.time() + 120
    while time.time() < limite:
        if not app_em_primeiro_plano():
            # Cortina de notificações ou outro app por cima: recolhe e traz o Livo de volta.
            shell('cmd statusbar collapse')
            shell(f'am start -n {PACOTE}/.MainActivity')
            time.sleep(2)
        nos = ler_tela()
        if achar(nos, 'Crise em andamento') or achar(nos, 'Crise'):
            return
        # Restos de um teste interrompido: formulário, painel de complemento ou ajuda abertos.
        for rotulo in ('Sair sem salvar os dados', 'Fechar registro de crise', 'Entendi, fechar ajuda', 'Fechar'):
            no = achar(nos, rotulo)
            if no:
                log(f'Fechando "{rotulo}" deixado aberto...')
                tocar(no)
                time.sleep(1)
                break
        else:
            no = None
        if no:
            continue
        servidor = achar(nos, 'http://localhost:8081')
        if servidor:
            log('Launcher de desenvolvimento: conectando ao Metro...')
            tocar(servidor)
            time.sleep(10)
            continue
        if achar(nos, 'Tap to Copy Report') or achar(nos, 'Log in to Expo'):
            shell('input keyevent KEYCODE_BACK')
        time.sleep(2)
    raise FalhaNoTeste('O Livo não chegou à tela principal.')


def enviar_experimento(modelo: str, prompt: str) -> None:
    experimento = {
        'id': f'{modelo}_{prompt}',
        'prompt': prompt,
        'modelo': modelo,
        # Horário do celular, que é o relógio que o app usa para a validade de 5 minutos.
        'ultimo_uso': int(shell('date +%s').strip()) * 1000,
    }
    conteudo = json.dumps(experimento, ensure_ascii=False).encode()
    adb('shell', f"run-as {PACOTE} sh -c 'cat > files/experimento.json'", entrada=conteudo)
    copia = json.loads(shell(f'run-as {PACOTE} cat files/experimento.json'))
    if (copia.get('modelo'), copia.get('prompt')) != (modelo, prompt):
        raise FalhaNoTeste('O experimento enviado ao app não confere.')


def remover_experimento() -> None:
    try:
        shell(f'run-as {PACOTE} rm -f files/experimento.json')
    except FalhaNoTeste as erro:
        log(f'Aviso: não foi possível apagar files/experimento.json no app ({erro}).')


# ------------------------------------------------------------------ fluxo no app

def ir_para_aba_crise() -> list[No]:
    nos = ler_tela()
    aba = achar(nos, 'Crise em andamento') or achar(nos, 'Crise')
    if not aba:
        shell('input keyevent KEYCODE_BACK')
        time.sleep(1)
        nos = ler_tela()
        aba = achar(nos, 'Crise em andamento') or achar(nos, 'Crise')
    if not aba:
        raise FalhaNoTeste('Não encontrei a aba da crise.')
    tocar(aba)
    time.sleep(2)
    return ler_tela()


def finalizar_crise() -> None:
    log('Finalizando a crise...')
    no = None
    for _ in range(6):
        nos = ler_tela()
        no = achar(nos, 'Finalizar e salvar esta crise')
        if no:
            break
        rolar(nos, para_baixo=False)
    if not no:
        raise FalhaNoTeste('Botão "Finalizar" não encontrado.')
    tocar(no)
    tocar_rotulo('Finalizar e salvar a crise')
    # A tela "Crise registrada" fica só 3 s e dá lugar ao estado sem crise; vale qualquer uma.
    limite = time.time() + 30
    while time.time() < limite:
        nos = ler_tela()
        if achar(nos, 'Crise registrada', prefixo=True) or achar(nos, 'Registrar uma nova crise'):
            log('Crise finalizada.')
            return
        time.sleep(1)
    raise FalhaNoTeste('A crise não foi finalizada: nem "Crise registrada" nem o estado sem crise apareceram.')


def abrir_formulario_limpo() -> None:
    """Abre o formulário e descarta um rascunho anterior, se houver."""
    tocar_rotulo('Registrar uma nova crise')
    esperar('Fechar registro de crise')
    tocar_rotulo('Fechar registro de crise')
    tocar_rotulo('Sair sem salvar os dados')
    tocar_rotulo('Registrar uma nova crise')
    esperar('Passo 1 de 5', prefixo=True)


def fechar_teclado() -> None:
    """Recolhe o teclado, se aberto: ele cobre o rodapé, mas o rodapé continua na árvore da
    tela, e o toque em "Avançar" cairia numa tecla."""
    if 'mInputShown=true' in shell('dumpsys input_method'):
        shell('input keyevent KEYCODE_BACK')
        time.sleep(1)


def avancar(passo: int) -> None:
    fechar_teclado()
    tocar_rotulo('Avançar')
    esperar(f'Passo {passo + 1} de 5', prefixo=True)


def fechar_ajuda_se_aberta() -> None:
    nos = ler_tela()
    botao = achar(nos, 'Entendi, fechar ajuda')
    if botao:
        tocar(botao)
        time.sleep(1)


def preencher_intensidade(valor: int) -> None:
    fechar_ajuda_se_aberta()
    escala = esperar('Nível da dor', prefixo=True)  # a descrição inclui o valor atual
    linha = (escala.y2 - escala.y1) / 11
    y = int(escala.y1 + (10 - valor + 0.5) * linha)
    shell(f'input tap {escala.centro[0]} {y}')
    time.sleep(1)


def marcar(rotulo: str) -> None:
    tocar_rotulo(rotulo, rolando=True)


def preencher_formulario(registro: dict) -> None:
    log('Criando nova crise e preenchendo o formulário...')
    abrir_formulario_limpo()
    avancar(1)  # horário: mantém "agora"

    preencher_intensidade(registro['intensidade_dor'])
    avancar(2)

    if registro.get('localizacao'):
        marcar(LOCAIS[registro['localizacao']])
        if registro.get('lado'):
            marcar(LADOS[registro['lado']])
    avancar(3)

    for chave, rotulo in SINTOMAS.items():
        if registro['sintomas_associados'].get(chave):
            marcar(rotulo)
    avancar(4)

    for medicamento in registro.get('medicamentos_tomados', []):
        if medicamento == 'nenhum':
            marcar('Não tomei nenhum remédio')
        elif medicamento in MEDICAMENTOS:
            marcar(MEDICAMENTOS[medicamento])
        else:
            tocar_rotulo('Nome do medicamento personalizado', rolando=True)
            digitar(medicamento)
            tocar_rotulo('Adicionar medicamento')
    fechar_teclado()
    tocar_rotulo('Avançar')  # último passo: salva a crise
    esperar('Adicionar mais detalhes por voz ou texto', timeout=30, rolando=True)
    log('Crise criada.')


def ligar_ia_local() -> None:
    caixa = esperar('IA local (beta)')
    if caixa.marcado:
        return
    tocar(caixa)
    time.sleep(1)
    nos = ler_tela()
    ativar = next((n for n in nos if n.texto.lower() == 'ativar'), None)
    if ativar:  # alerta de download dos modelos
        log('O modelo ainda não está no celular: o app vai baixá-lo antes da análise.')
        tocar(ativar)
        time.sleep(1)
    if not esperar('IA local (beta)').marcado:
        raise FalhaNoTeste('Não foi possível ligar a IA local.')


def escrever_relato(relato: str) -> str:
    campo = esperar('Detalhes adicionais em texto')
    tocar(campo)
    time.sleep(1)
    campo = esperar('Detalhes adicionais em texto')
    if not campo.focado:
        raise FalhaNoTeste('O campo de detalhes não recebeu o foco.')
    if campo.texto and campo.texto != 'Escreva detalhes adicionais...':
        yadb('-keyboardClear')
    digitado = ' '.join(relato.split())
    digitar(digitado)
    time.sleep(1)
    campo = esperar('Detalhes adicionais em texto')
    if campo.texto != digitado:
        raise FalhaNoTeste(f'O texto no campo não confere com o relato.\nCampo: {campo.texto!r}')
    return digitado


def pastas_de_execucao() -> set[str]:
    saida = shell(f'ls {PASTA_CELULAR} 2>/dev/null || true')
    return {p for p in saida.split() if p.startswith('run_')}


def esperar_execucao(antes: set[str], timeout: int) -> str:
    log('Analisando com o modelo local...')
    limite = time.time() + timeout
    ultimo_estado = ''
    while time.time() < limite:
        for pasta in sorted(pastas_de_execucao() - antes):
            if 'relatorio_mesclado.json' in shell(f'ls {PASTA_CELULAR}/{pasta}'):
                return pasta
        nos = ler_tela()
        textos = [n.texto for n in nos if n.texto]
        estado = next((t for t in textos if t.startswith(('Baixando', 'Carregando', 'Transcrevendo', 'Extraindo'))), '')
        if estado and estado != ultimo_estado:
            log(f'  {estado}')
            ultimo_estado = estado
        erro = next((t for t in textos if 'inválido' in t or t.startswith(('Erro', 'Modelo não'))
                     or 'failed to load' in t.lower() or 'unable to load' in t.lower()), None)
        if erro:
            raise FalhaNoTeste(f'O app mostrou um erro: {erro}')
        time.sleep(5)
    raise FalhaNoTeste(f'A análise não terminou em {timeout} s.')


# --------------------------------------------------------------------- resultado

CAMPOS_DO_FORMULARIO = ('intensidade_dor', 'localizacao', 'lado')


def conferir_registro(esperado: dict, preenchido: dict) -> list[str]:
    """Compara o que o formulário consegue preencher com o que o app enviou ao modelo."""
    diferencas = [
        f'{c}: esperado {esperado.get(c)!r}, app {preenchido.get(c)!r}'
        for c in CAMPOS_DO_FORMULARIO if esperado.get(c) != preenchido.get(c)
    ]
    for chave in SINTOMAS:
        if bool(esperado['sintomas_associados'].get(chave)) != bool(preenchido['sintomas_associados'].get(chave)):
            diferencas.append(f'sintomas_associados.{chave}: esperado {esperado["sintomas_associados"].get(chave)}')
    meds_esperados = {m for m in esperado.get('medicamentos_tomados', []) if m != 'nenhum'}
    if meds_esperados != set(preenchido.get('medicamentos_tomados', [])):
        diferencas.append(f'medicamentos_tomados: esperado {sorted(meds_esperados)}, app {preenchido.get("medicamentos_tomados")}')
    return diferencas


def salvar_resultado(pasta: str, combinacao: dict, entrada: Path, destino: Path, info: dict) -> Path:
    destino.mkdir(parents=True, exist_ok=True)
    adb('pull', f'{PASTA_CELULAR}/{pasta}', str(destino), timeout=300)
    pasta_local = destino / pasta

    copia_entrada = pasta_local / 'entrada_usada'
    copia_entrada.mkdir(exist_ok=True)
    for nome in ('relato.txt', 'registro.json', 'registroUnificado.json'):
        if (entrada / nome).exists():
            shutil.copy(entrada / nome, copia_entrada / nome)

    configuracao = json.loads((pasta_local / 'configuracao.json').read_text())
    # Dependem de relatorio_preenchido.json e texto_digitado.txt, cujo salvamento está
    # comentado no app (services/onDeviceComplement.ts).
    # preenchido = json.loads((pasta_local / 'relatorio_preenchido.json').read_text())
    # registro = json.loads((entrada / 'registro.json').read_text())
    # texto_app = (pasta_local / 'texto_digitado.txt').read_text()

    info['conferencias'] = {
        'prompt_confere': configuracao['prompt'] == combinacao['prompt'],
        'modelo_confere': configuracao['modelo']['id'] == combinacao['modelo'],
        # 'registro_diferencas': conferir_registro(registro, preenchido),
        # 'relato_confere': texto_app == info['relato_digitado'],
    }
    # (pasta_local / 'execucao.json').write_text(json.dumps(info, indent=2, ensure_ascii=False))
    return pasta_local


# ----------------------------------------------------------------------- plano

ARQUIVO_MODELOS = RAIZ_BENCHMARKS.parent / 'services' / 'onDeviceModels.ts'
PASTA_ENTRADAS = RAIZ_BENCHMARKS / 'entradas'


def modelos_do_catalogo() -> list[str]:
    """Lê os ids de ModeloId em services/onDeviceModels.ts, para não duplicar a lista aqui."""
    texto = ARQUIVO_MODELOS.read_text()
    tipo = re.search(r'export type ModeloId\s*=([^;]+);', texto)
    if not tipo:
        raise FalhaNoTeste(f'Não encontrei "export type ModeloId" em {ARQUIVO_MODELOS}.')
    return re.findall(r"'([^']+)'", tipo.group(1))


def carregar_entrada(pasta: Path) -> tuple[dict, str]:
    registro = json.loads((pasta / 'registro.json').read_text())
    nome = pasta.name
    intensidade = registro.get('intensidade_dor')
    if not isinstance(intensidade, int) or not 0 <= intensidade <= 10:
        raise FalhaNoTeste(f'{nome}/registro.json: "intensidade_dor" precisa ser um inteiro de 0 a 10 (o formulário exige).')
    if registro.get('localizacao') not in (None, *LOCAIS):
        raise FalhaNoTeste(f'{nome}/registro.json: localização "{registro.get("localizacao")}" não existe no formulário.')
    if registro.get('lado') not in (None, *LADOS):
        raise FalhaNoTeste(f'{nome}/registro.json: lado "{registro.get("lado")}" não existe no formulário.')
    if registro.get('lado') and not registro.get('localizacao'):
        raise FalhaNoTeste(f'{nome}/registro.json: o formulário só mostra o lado depois de escolher a localização.')
    sem_campo = [c for c in ('qualidade_dor', 'inicio_estimado', 'fatores_desencadeantes', 'resumo') if registro.get(c)]
    if registro['sintomas_associados'].get('outros'):
        sem_campo.append('sintomas_associados.outros')
    if sem_campo:
        log(f'Aviso: {nome}: o formulário não tem campo para {", ".join(sem_campo)}; esses valores não entram na crise.')

    relato = (pasta / 'relato.txt').read_text().strip()
    if not relato:
        raise FalhaNoTeste(f'{nome}/relato.txt está vazio.')
    return registro, relato


def montar_plano(args: argparse.Namespace, saida: Path) -> tuple[list[dict], int]:
    catalogo = modelos_do_catalogo()
    modelos = args.modelos or catalogo
    desconhecidos = [m for m in modelos if m not in catalogo]
    if desconhecidos:
        raise FalhaNoTeste(f'Modelos fora do catálogo: {", ".join(desconhecidos)}. Use {", ".join(catalogo)}.')
    prompts = args.prompts or list(PROMPTS)
    invalidos = [p for p in prompts if p not in PROMPTS]
    if invalidos:
        raise FalhaNoTeste(f'Prompts inexistentes: {", ".join(invalidos)}. Use {", ".join(PROMPTS)}.')
    todas = sorted(p.name for p in PASTA_ENTRADAS.iterdir() if (p / 'registro.json').exists())
    entradas = args.entradas or todas
    faltando = [e for e in entradas if e not in todas]
    if faltando:
        raise FalhaNoTeste(f'Entradas não encontradas em {PASTA_ENTRADAS}: {", ".join(faltando)}.')

    # A semente fica em output/plano.json para que uma série retomada mantenha a mesma ordem.
    arquivo_plano = saida / 'plano.json'
    if args.semente is not None:
        semente = args.semente
    elif arquivo_plano.exists():
        semente = json.loads(arquivo_plano.read_text())['semente']
    else:
        semente = random.SystemRandom().randrange(1_000_000)
    saida.mkdir(parents=True, exist_ok=True)
    arquivo_plano.write_text(json.dumps({'semente': semente}, indent=2))

    # Cada combinação aparece "repeticoes" vezes; o número da repetição é dado ao executar.
    plano = [
        {'modelo': m, 'prompt': p, 'entrada': e}
        for m in modelos for p in prompts for e in entradas for _ in range(args.repeticoes)
    ]
    random.Random(semente).shuffle(plano)
    return plano, semente


def destino_da(combinacao: dict, saida: Path) -> Path:
    return saida / f'{combinacao["modelo"]}_{combinacao["prompt"]}' / combinacao['entrada']


def execucoes_concluidas(destino: Path) -> int:
    # Toda execução copiada tem relatorio_mesclado.json: o script só copia depois dele.
    return len(list(destino.glob('run_*/relatorio_mesclado.json'))) if destino.exists() else 0


# -------------------------------------------------------------------------- main

def executar_combinacao(combinacao: dict, registro: dict, relato: str, saida: Path,
                        finalizar_aberta: bool, timeout: int, semente: int) -> Path:
    inicio = datetime.now().astimezone()
    abrir_app()
    enviar_experimento(combinacao['modelo'], combinacao['prompt'])

    nos = ir_para_aba_crise()
    if achar(nos, 'Finalizar e salvar esta crise') or achar(nos, 'Crise em andamento'):
        if not finalizar_aberta:
            raise FalhaNoTeste(
                'Já existe uma crise em andamento. Finalize-a no app ou rode com --finalizar-crise-aberta.'
            )
        finalizar_crise()
        time.sleep(3)
        ir_para_aba_crise()

    preencher_formulario(registro)
    tocar_rotulo('Adicionar mais detalhes por voz ou texto', rolando=True)
    ligar_ia_local()
    digitado = escrever_relato(relato)

    antes = pastas_de_execucao()
    tocar_rotulo('Analisar texto escrito')
    pasta = esperar_execucao(antes, timeout)
    log(f'Execução gravada no celular: {pasta}')

    esperar_sumir('Complementar registro')
    finalizar_crise()

    info = {
        **combinacao,
        'semente': semente,
        'inicio': inicio.isoformat(timespec='seconds'),
        'fim': datetime.now().astimezone().isoformat(timespec='seconds'),
        'pasta_no_celular': f'{PASTA_CELULAR}/{pasta}',
        'relato_original': relato,
        'relato_digitado': digitado,
    }
    entrada = PASTA_ENTRADAS / combinacao['entrada']
    local = salvar_resultado(pasta, combinacao, entrada, destino_da(combinacao, saida), info)
    c = info['conferencias']
    log(
        f'  prompt {"ok" if c["prompt_confere"] else "DIFERENTE"}, '
        f'modelo {"ok" if c["modelo_confere"] else "DIFERENTE"}'
        # f', relato {"ok" if c["relato_confere"] else "DIFERENTE"}, '
        # f'registro {"ok" if not c["registro_diferencas"] else c["registro_diferencas"]}'
    )
    return local


def executar(args: argparse.Namespace) -> int:
    global ADB
    saida = Path(args.saida).resolve()
    plano, semente = montar_plano(args, saida)
    entradas = {e: carregar_entrada(PASTA_ENTRADAS / e) for e in sorted({c['entrada'] for c in plano})}

    # Retomada: cada combinação (modelo, prompt, entrada) roda até ter "repeticoes" resultados
    # em output/. Pula, na ordem do plano, tantas ocorrências quantas já estão feitas.
    feitas: dict[tuple, int] = {}
    puladas: dict[tuple, int] = {}
    pendentes = []
    for combinacao in plano:
        chave = (combinacao['modelo'], combinacao['prompt'], combinacao['entrada'])
        if chave not in feitas:
            feitas[chave] = execucoes_concluidas(destino_da(combinacao, saida))
            puladas[chave] = 0
        if puladas[chave] < feitas[chave]:
            puladas[chave] += 1
        else:
            pendentes.append(combinacao)
    log(f'Plano: {len(plano)} execuções (semente {semente}); já feitas {len(plano) - len(pendentes)}; '
        f'faltam {len(pendentes)}.')
    if not pendentes:
        return 0

    ADB = caminho_adb()
    checar_celular()
    checar_metro()
    area_de_transferencia = preparar_yadb()

    concluidas = 0
    falhas_seguidas = 0
    # A primeira execução respeita --finalizar-crise-aberta. Depois de uma falha, a crise que
    # ficou aberta foi criada pelo próprio script e pode ser finalizada.
    finalizar_aberta = args.finalizar_crise_aberta
    try:
        for n, combinacao in enumerate(pendentes, 1):
            combinacao = {**combinacao, 'repeticao': execucoes_concluidas(destino_da(combinacao, saida)) + 1}
            log(f'=== {n}/{len(pendentes)}: {combinacao["modelo"]} + {combinacao["prompt"]} + '
                f'{combinacao["entrada"]} (repetição {combinacao["repeticao"]})')
            try:
                local = executar_combinacao(combinacao, *entradas[combinacao['entrada']], saida,
                                            finalizar_aberta, args.timeout, semente)
                log(f'Resultado em {local}')
                concluidas += 1
                falhas_seguidas = 0
            except FalhaNoTeste as erro:
                falhas_seguidas += 1
                log(f'FALHA nesta execução: {erro}')
                with open(saida / 'falhas.log', 'a') as registro_falhas:
                    registro_falhas.write(json.dumps({**combinacao, 'quando': datetime.now().astimezone().isoformat(timespec='seconds'),
                                                      'erro': str(erro)}, ensure_ascii=False) + '\n')
                if falhas_seguidas >= args.max_falhas_seguidas:
                    raise FalhaNoTeste(f'{falhas_seguidas} falhas seguidas; série interrompida. Rode de novo para retomar.')
                abrir_app()
            finalizar_aberta = True
    finally:
        restaurar_area_de_transferencia(area_de_transferencia)
        remover_experimento()

    log(f'Concluído: {concluidas} execução(ões) nesta rodada.')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--modelos', nargs='+', help='Ids do catálogo (padrão: todos).')
    parser.add_argument('--prompts', nargs='+', help='A.2, A.3 e/ou A.4 (padrão: os três).')
    parser.add_argument('--entradas', nargs='+', help='Pastas de benchmarks/entradas (padrão: todas).')
    parser.add_argument('--repeticoes', type=int, default=7, help='Repetições de cada combinação (padrão: 7).')
    parser.add_argument('--semente', type=int, help='Semente da ordem (padrão: a de output/plano.json ou uma nova).')
    parser.add_argument('--saida', default=str(SAIDA_PADRAO), help='Pasta de saída (padrão: benchmarks/output).')
    parser.add_argument('--timeout', type=int, default=1800,
                        help='Tempo máximo de cada análise, em segundos; inclui um download do modelo, se preciso (padrão: 1800).')
    parser.add_argument('--max-falhas-seguidas', type=int, default=3,
                        help='Interrompe a série depois de tantas falhas seguidas (padrão: 3).')
    parser.add_argument('--finalizar-crise-aberta', action='store_true',
                        help='Se já houver uma crise em andamento no início, finaliza e salva antes de começar.')
    args = parser.parse_args()
    try:
        return executar(args)
    except FalhaNoTeste as erro:
        log(f'FALHA: {erro}')
        return 1


if __name__ == '__main__':
    sys.exit(main())
