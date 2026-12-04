"""Consolida benchmarks/output/ em resultados.csv: uma linha por tentativa de execução.

Fontes, por série (pasta passada em --saida ao livo_teste.py):
  <serie>/<modelo>_<prompt>/<entrada>/run_*/   execuções concluídas (arquivos do app)
  <serie>/execucoes.jsonl                       metadados das concluídas (repetição, tentativa,
                                                celular); só nas séries feitas depois desta versão
  <serie>/falhas.log                            tentativas que falharam
  <serie>/plano.json                            marca uma série do script com plano e retomada

O CSV é sempre reescrito do zero a partir desses arquivos, então regenerá-lo não duplica
linhas. As regras de cada coluna estão no README de benchmarks/.
"""

from __future__ import annotations

import csv
import json
import os
import re
import unicodedata
from datetime import datetime
from pathlib import Path

NOME_CSV = 'resultados.csv'

ESCALARES = (  # (campo do gabarito, campo do relatorio_mesclado)
    ('intensidade_dor', 'intensity'),
    ('localizacao', 'location'),
    ('lado', 'side'),
)
SINTOMAS = ('nausea', 'vomito', 'fotofobia', 'fonofobia', 'aura', 'tontura')
LISTAS = ('medicamentos_tomados', 'fatores_desencadeantes')
CAMPOS_AVALIADOS = len(ESCALARES) + len(SINTOMAS) + len(LISTAS)

# Intervalos do coletor nativo (RuntimeMetricsModule.kt): RAM a cada 100 ms; memória gráfica
# e temperaturas a cada 500 ms.
INTERVALO_RAM_MS = 100
INTERVALO_LENTO_MS = 500

METRICAS_HARDWARE = (
    'pico_ram_mb',
    'pico_gpu_graphics_mb',
    'temperatura_cpu_max_c',
    'temperatura_gpu_max_c',
    'temperatura_bateria_max_c',
)

COLUNAS = [
    'serie', 'dispositivo_id', 'dispositivo_modelo', 'modelo_llm', 'prompt', 'entrada',
    'repeticao', 'tentativa', 'pasta_execucao', 'inicio_analise', 'falha_registrada_em',
    'status_execucao', 'motivo_falha',
    'json_valido',
    'latencia_prefill_ms', 'latencia_decode_ms', 'vazao_tokens_por_segundo',
    'rodou_em_gpu',
]
for _metrica in METRICAS_HARDWARE:
    COLUNAS += [_metrica, f'status_{_metrica}']
for _campo, _ in ESCALARES:
    COLUNAS += [f'acerto_{_campo}', f'resultado_{_campo}']
for _sintoma in SINTOMAS:
    COLUNAS += [f'acerto_sintomas_{_sintoma}', f'resultado_sintomas_{_sintoma}']
for _lista in LISTAS:
    COLUNAS += [f'acerto_{_lista}', f'ausentes_{_lista}', f'extras_{_lista}']
COLUNAS += [
    'campos_avaliados', 'total_acertos', 'taxa_acerto',
    'unidades_esperadas', 'total_omissoes', 'taxa_omissoes',
    'unidades_reportadas', 'total_invencoes', 'taxa_invencoes',
    'escalares_esperados', 'total_divergencias', 'taxa_divergencias',
]


# ----------------------------------------------------------------------- utilidades

def booleano(valor: bool | None) -> str:
    return '' if valor is None else ('true' if valor else 'false')


def ler_json(caminho: Path):
    try:
        return json.loads(caminho.read_text())
    except (OSError, ValueError):
        return None


def normalizar(texto: str) -> str:
    """Comparação de textos: minúsculas, sem acentos, espaços simples."""
    sem_acento = ''.join(c for c in unicodedata.normalize('NFKD', str(texto)) if not unicodedata.combining(c))
    return ' '.join(sem_acento.lower().split())


def data_da_pasta(nome: str) -> datetime | None:
    """run_<modelo>_2026-12-04T05-55-06-562-0300 (ou ...Z, das versões antigas) -> datetime."""
    achado = re.search(r'(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})([+-]\d{4}|Z)$', nome)
    if not achado:
        return None
    data, h, m, s, ms, fuso = achado.groups()
    fuso = '+0000' if fuso == 'Z' else fuso
    return datetime.strptime(f'{data}T{h}:{m}:{s}.{ms}{fuso}', '%Y-%m-%dT%H:%M:%S.%f%z')


# ------------------------------------------------------------------------ json_valido

def _objeto_balanceado(texto: str) -> str | None:
    inicio = texto.find('{')
    if inicio < 0:
        return None
    profundidade, em_texto, escapado = 0, False, False
    for i in range(inicio, len(texto)):
        c = texto[i]
        if em_texto:
            if escapado:
                escapado = False
            elif c == '\\':
                escapado = True
            elif c == '"':
                em_texto = False
            continue
        if c == '"':
            em_texto = True
        elif c == '{':
            profundidade += 1
        elif c == '}':
            profundidade -= 1
            if profundidade == 0:
                return texto[inicio:i + 1]
    return None


def json_valido(bruta: str) -> bool:
    """True se a resposta contém um objeto JSON válido sem reparos: o texto inteiro, o texto sem
    as cercas ```json, ou o primeiro objeto {...} balanceado. Vírgulas finais, comentários e
    outros desvios tornam a resposta inválida, mesmo que o parser do app consiga repará-los."""
    sem_cercas = re.sub(r'```json|```', '', bruta, flags=re.IGNORECASE).strip()
    for candidato in (bruta.strip(), sem_cercas, _objeto_balanceado(sem_cercas)):
        if not candidato:
            continue
        try:
            if isinstance(json.loads(candidato), dict):
                return True
        except ValueError:
            pass
    return False


def arquivo_resposta_bruta(pasta: Path, configuracao: dict | None) -> Path | None:
    if configuracao and isinstance(configuracao.get('modelo'), dict) and configuracao['modelo'].get('arquivo'):
        caminho = pasta / (re.sub(r'\.gguf$', '', configuracao['modelo']['arquivo'], flags=re.IGNORECASE) + '.txt')
        return caminho if caminho.exists() else None
    candidatos = [p for p in pasta.glob('*.txt') if p.name not in ('texto_digitado.txt', 'whisper.txt')]
    return candidatos[0] if len(candidatos) == 1 else None


# ------------------------------------------------------------------- hardware

def _status_sem_amostra(duracao_ms, intervalo_ms: int) -> str:
    # O coletor tira uma amostra no início e outra ao parar: zero amostras numa fase mais
    # longa que o intervalo indica que todas as leituras falharam.
    if duracao_ms is None:
        return 'desconhecido'
    return 'sem_amostras' if duracao_ms < intervalo_ms else 'falha_coleta'


def metricas_de_hardware(metricas: dict | None) -> tuple[dict, bool | None]:
    """Valor e status de cada métrica da fase de inferência; devolve também rodou_em_gpu."""
    valores = {m: '' for m in METRICAS_HARDWARE}
    status = {m: 'desconhecido' for m in METRICAS_HARDWARE}
    if metricas is None:
        return {**valores, **{f'status_{m}': s for m, s in status.items()}}, None

    backend = metricas.get('backend')
    gpu = backend.get('gpu') if isinstance(backend, dict) and isinstance(backend.get('gpu'), bool) else None

    if 'recursos' not in metricas:
        status = {m: 'indisponivel' for m in METRICAS_HARDWARE}  # versão sem o coletor
    elif isinstance(metricas['recursos'], dict) and isinstance(metricas['recursos'].get('fases', {}).get('inferencia'), dict):
        recursos = metricas['recursos']
        fase = recursos['fases']['inferencia']
        duracao = fase.get('duracao_ms')
        zonas = recursos.get('zonas_termicas_lidas')
        zonas_gpu = [z for z in zonas if 'gpu' in z.lower() or 'mali' in z.lower()] if isinstance(zonas, list) else None
        zonas_cpu = [z for z in zonas if z not in zonas_gpu] if isinstance(zonas, list) else None

        def avaliar(metrica, valor, amostras, intervalo, sem_sensor: bool | None):
            if amostras == 0:
                status[metrica] = _status_sem_amostra(duracao, intervalo)
            elif isinstance(valor, (int, float)):
                valores[metrica] = valor
                status[metrica] = 'medido'
            elif valor is None and amostras:
                status[metrica] = 'desconhecido' if sem_sensor is None else ('indisponivel' if sem_sensor else 'falha_coleta')

        avaliar('pico_ram_mb', fase.get('pico_ram_mb'), fase.get('amostras_ram'), INTERVALO_RAM_MS, None)
        if gpu is False:
            status['pico_gpu_graphics_mb'] = 'nao_se_aplica'
        elif gpu is True:
            avaliar('pico_gpu_graphics_mb', fase.get('pico_gpu_graphics_mb'), fase.get('amostras_meminfo'),
                    INTERVALO_LENTO_MS, None)
        amostras_t = fase.get('amostras_temperatura')
        avaliar('temperatura_cpu_max_c', fase.get('temperatura_cpu_max_c'), amostras_t, INTERVALO_LENTO_MS,
                None if zonas_cpu is None else not zonas_cpu)
        avaliar('temperatura_gpu_max_c', fase.get('temperatura_gpu_max_c'), amostras_t, INTERVALO_LENTO_MS,
                None if zonas_gpu is None else not zonas_gpu)
        bateria_sem_sensor = None
        if 'temperatura_bateria_inicio_c' in recursos or 'temperatura_bateria_fim_c' in recursos:
            bateria_sem_sensor = recursos.get('temperatura_bateria_inicio_c') is None and recursos.get('temperatura_bateria_fim_c') is None
        avaliar('temperatura_bateria_max_c', fase.get('temperatura_bateria_max_c'), amostras_t, INTERVALO_LENTO_MS,
                bateria_sem_sensor)
    # recursos == null: o coletor devolveu nada (falha ao parar ou sessão não iniciada); as
    # duas causas não se distinguem nos arquivos, então fica "desconhecido".

    if gpu is False:  # sem GPU, a memória gráfica não se aplica, haja ou não coletor
        status['pico_gpu_graphics_mb'] = 'nao_se_aplica'
    valores['pico_gpu_graphics_mb'] = valores['pico_gpu_graphics_mb'] if gpu is True else ''
    return {**valores, **{f'status_{m}': s for m, s in status.items()}}, gpu


# ----------------------------------------------------------------- qualidade

def _medicamentos(itens) -> set[str]:
    return {normalizar(m) for m in itens or [] if normalizar(m) != 'nenhum'}


def qualidade(gabarito: dict, final: dict) -> dict:
    """Compara o gabarito (registroUnificado.json) com o registro final (relatorio_mesclado.json).
    Regras e denominadores: README de benchmarks/, seção "Taxas"."""
    linha = {}
    acertos = omissoes = invencoes = divergencias = 0
    esperadas = reportadas = escalares_esperados = 0

    for campo, chave_final in ESCALARES:
        esperado, obtido = gabarito.get(campo), final.get(chave_final)
        if isinstance(esperado, str):
            esperado = normalizar(esperado)
        if isinstance(obtido, str):
            obtido = normalizar(obtido)
        if esperado is not None:
            esperadas += 1
            escalares_esperados += 1
        if obtido is not None:
            reportadas += 1
        if esperado == obtido:
            resultado = 'correto'
        elif obtido is None:
            resultado, omissoes = 'omissao', omissoes + 1
        elif esperado is None:
            resultado, invencoes = 'invencao', invencoes + 1
        else:
            resultado, divergencias = 'divergente', divergencias + 1
        acertos += resultado == 'correto'
        linha[f'acerto_{campo}'] = booleano(resultado == 'correto')
        linha[f'resultado_{campo}'] = resultado

    sintomas_finais = set(final.get('symptoms') or [])
    esperados_sintomas = gabarito.get('sintomas_associados') or {}
    for sintoma in SINTOMAS:
        esperado, obtido = bool(esperados_sintomas.get(sintoma)), sintoma in sintomas_finais
        esperadas += esperado
        reportadas += obtido
        if esperado == obtido:
            resultado = 'correto'
        elif esperado:
            resultado, omissoes = 'omissao', omissoes + 1
        else:
            resultado, invencoes = 'invencao', invencoes + 1
        acertos += resultado == 'correto'
        linha[f'acerto_sintomas_{sintoma}'] = booleano(resultado == 'correto')
        linha[f'resultado_sintomas_{sintoma}'] = resultado

    listas_finais = {
        'medicamentos_tomados': _medicamentos((final.get('medications') or []) + (final.get('customMedications') or [])),
        'fatores_desencadeantes': {normalizar(f) for f in final.get('triggers') or []},
    }
    listas_esperadas = {
        'medicamentos_tomados': _medicamentos(gabarito.get('medicamentos_tomados')),
        'fatores_desencadeantes': {normalizar(f) for f in gabarito.get('fatores_desencadeantes') or []},
    }
    for lista in LISTAS:
        esperado, obtido = listas_esperadas[lista], listas_finais[lista]
        ausentes, extras = len(esperado - obtido), len(obtido - esperado)
        esperadas += len(esperado)
        reportadas += len(obtido)
        omissoes += ausentes
        invencoes += extras
        acertos += esperado == obtido
        linha[f'acerto_{lista}'] = booleano(esperado == obtido)
        linha[f'ausentes_{lista}'] = ausentes
        linha[f'extras_{lista}'] = extras

    def taxa(parte: int, total: int):
        return round(parte / total, 4) if total else ''

    linha.update({
        'campos_avaliados': CAMPOS_AVALIADOS,
        'total_acertos': acertos,
        'taxa_acerto': taxa(acertos, CAMPOS_AVALIADOS),
        'unidades_esperadas': esperadas,
        'total_omissoes': omissoes,
        'taxa_omissoes': taxa(omissoes, esperadas),
        'unidades_reportadas': reportadas,
        'total_invencoes': invencoes,
        'taxa_invencoes': taxa(invencoes, reportadas),
        'escalares_esperados': escalares_esperados,
        'total_divergencias': divergencias,
        'taxa_divergencias': taxa(divergencias, escalares_esperados),
    })
    return linha


# --------------------------------------------------------------------- séries

def _linhas_jsonl(caminho: Path) -> list[dict]:
    if not caminho.exists():
        return []
    linhas, vistas = [], set()
    for texto in caminho.read_text().splitlines():
        texto = texto.strip()
        if not texto or texto in vistas:
            continue
        vistas.add(texto)
        try:
            linhas.append(json.loads(texto))
        except ValueError:
            pass
    return linhas


def series(raiz: Path) -> list[Path]:
    encontradas = {p.parent for p in raiz.rglob('plano.json')}
    encontradas |= {p.parent for p in raiz.rglob('falhas.log')}
    encontradas |= {p.parent.parent.parent for p in raiz.rglob('run_*') if p.is_dir() and p.parent.parent.parent.is_dir()
                    and 'entrada_usada' not in p.parts}
    return sorted(encontradas)


def linhas_da_serie(raiz: Path, serie: Path) -> list[dict]:
    nome_serie = serie.relative_to(raiz).as_posix() or '.'
    com_plano = (serie / 'plano.json').exists()
    metadados = {m.get('pasta'): m for m in _linhas_jsonl(serie / 'execucoes.jsonl') if m.get('pasta')}

    # Tentativas: concluídas (pastas run_*) e falhas (falhas.log), por combinação.
    tentativas: list[dict] = []
    for pasta in sorted(serie.glob('*/*/run_*')):
        if not pasta.is_dir() or not (pasta / 'relatorio_mesclado.json').exists():
            continue
        configuracao = ler_json(pasta / 'configuracao.json')
        modelo_prompt = pasta.parent.parent.name
        modelo, _, prompt = modelo_prompt.rpartition('_')
        if configuracao:
            modelo = (configuracao.get('modelo') or {}).get('id', modelo)
            prompt = configuracao.get('prompt', prompt)
        tentativas.append({
            'tipo': 'concluida', 'pasta': pasta, 'configuracao': configuracao,
            'modelo': modelo, 'prompt': prompt, 'entrada': pasta.parent.name,
            'quando': data_da_pasta(pasta.name), 'meta': metadados.get(pasta.name, {}),
        })
    for falha in _linhas_jsonl(serie / 'falhas.log'):
        quando = None
        try:
            quando = datetime.fromisoformat(falha.get('quando', ''))
        except ValueError:
            pass
        tentativas.append({
            'tipo': 'falha', 'modelo': falha.get('modelo', ''), 'prompt': falha.get('prompt', ''),
            'entrada': falha.get('entrada', ''), 'quando': quando, 'meta': falha,
        })

    # Repetição e tentativa: gravadas pelo script quando existem. Senão, numa série com
    # plano.json, seguem a regra do próprio script: repetição = concluídas anteriores + 1;
    # tentativa = posição entre as tentativas da mesma repetição, em ordem cronológica. Sem
    # plano.json (scripts anteriores, que não registravam falhas), ficam em branco.
    nunca = datetime.min.replace(tzinfo=datetime.now().astimezone().tzinfo)
    por_combinacao: dict[tuple, list[dict]] = {}
    for t in tentativas:
        por_combinacao.setdefault((t['modelo'], t['prompt'], t['entrada']), []).append(t)
    for grupo in por_combinacao.values():
        grupo.sort(key=lambda t: t['quando'] or nunca)
        concluidas = 0
        contagem_tentativas: dict = {}
        for t in grupo:
            repeticao = t['meta'].get('repeticao')
            if repeticao is None and t['tipo'] == 'concluida':
                repeticao = ler_json(t['pasta'] / 'execucao.json') or {}
                repeticao = repeticao.get('repeticao')
            if repeticao is None and com_plano:
                repeticao = concluidas + 1
            t['repeticao'] = repeticao
            tentativa = t['meta'].get('tentativa')
            if tentativa is None and com_plano and repeticao is not None:
                tentativa = contagem_tentativas.get(repeticao, 0) + 1
            if repeticao is not None:
                contagem_tentativas[repeticao] = contagem_tentativas.get(repeticao, 0) + 1
            t['tentativa'] = tentativa
            if t['tipo'] == 'concluida':
                concluidas += 1

    linhas = []
    for t in sorted(tentativas, key=lambda t: (t['modelo'], t['prompt'], t['entrada'], t['quando'] or nunca)):
        linha = {coluna: '' for coluna in COLUNAS}
        linha.update({
            'serie': nome_serie,
            'dispositivo_id': t['meta'].get('dispositivo_id', ''),
            'dispositivo_modelo': t['meta'].get('dispositivo_modelo', ''),
            'modelo_llm': t['modelo'], 'prompt': t['prompt'], 'entrada': t['entrada'],
            'repeticao': t['repeticao'] if t['repeticao'] is not None else '',
            'tentativa': t['tentativa'] if t['tentativa'] is not None else '',
        })
        if t['tipo'] == 'falha':
            linha.update({
                'status_execucao': 'falha',
                'motivo_falha': t['meta'].get('erro', ''),
                'falha_registrada_em': t['meta'].get('quando', ''),
            })
            for metrica in METRICAS_HARDWARE:
                linha[f'status_{metrica}'] = 'nao_se_aplica'  # sem execução concluída
            linhas.append(linha)
            continue

        pasta = t['pasta']
        linha.update({
            'pasta_execucao': pasta.relative_to(raiz).as_posix(),
            'inicio_analise': t['quando'].isoformat(timespec='milliseconds') if t['quando'] else '',
            'status_execucao': 'concluida',
        })
        bruta = arquivo_resposta_bruta(pasta, t['configuracao'])
        linha['json_valido'] = booleano(json_valido(bruta.read_text()) if bruta else None)

        metricas = ler_json(pasta / 'metricas.json')
        if metricas:
            linha['latencia_prefill_ms'] = metricas.get('latencia_prefill_ms',
                                                        (metricas.get('timings') or {}).get('prompt_ms', ''))
            linha['latencia_decode_ms'] = metricas.get('latencia_decode_ms', '')
            linha['vazao_tokens_por_segundo'] = metricas.get('vazao_tokens_por_segundo', '')
        hardware, gpu = metricas_de_hardware(metricas)
        linha.update(hardware)
        linha['rodou_em_gpu'] = booleano(gpu)

        gabarito = ler_json(pasta / 'entrada_usada' / 'registroUnificado.json')
        final = ler_json(pasta / 'relatorio_mesclado.json')
        if gabarito and final:
            linha.update(qualidade(gabarito, final))
        linhas.append(linha)
    return linhas


def gerar_csv(raiz: Path) -> Path:
    raiz = raiz.resolve()
    linhas = [linha for serie in series(raiz) for linha in linhas_da_serie(raiz, serie)]
    destino = raiz / NOME_CSV
    # Grava num arquivo temporário e troca de uma vez: duas séries (uma por celular) podem
    # regenerar o CSV ao mesmo tempo sem que uma leia ou deixe um arquivo pela metade.
    temporario = destino.with_name(f'.{NOME_CSV}.{os.getpid()}.tmp')
    with open(temporario, 'w', newline='', encoding='utf-8') as arquivo:
        escritor = csv.DictWriter(arquivo, fieldnames=COLUNAS)
        escritor.writeheader()
        escritor.writerows(linhas)
    os.replace(temporario, destino)
    return destino
