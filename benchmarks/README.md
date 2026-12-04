# Benchmarks do LLM local

Roda no celular o experimento de extração: modelo × prompt × entrada, com repetições.

## Antes de rodar

- Celular conectado por USB, com depuração USB ativa e tela desbloqueada.
- Build de desenvolvimento do Livo instalado e usuário logado.
- Metro rodando: `npm start` em `livo/`.

## Rodar

```bash
cd livo/benchmarks/scripts
python3 livo_teste.py                       # todos os modelos × A.2/A.3/A.4 × todas as entradas × 7
python3 livo_teste.py --modelos gemma-3-1b --prompts A.3 --entradas exemplo-01 --repeticoes 1
python3 livo_teste.py --help                # todas as opções
```

| Opção | Padrão |
|---|---|
| `--modelos` | todos de `services/onDeviceModels.ts` |
| `--prompts` | `A.2 A.3 A.4` |
| `--entradas` | todas as pastas de `entradas/` |
| `--repeticoes` | `7` |
| `--saida` | `output/` |
| `--finalizar-crise-aberta` | desligado |

Não mexa no celular durante a série. Para parar, use Ctrl+C; ao rodar de novo, continua de onde parou.

## Bancada (sem passar pelas telas)

`livo_teste_bancada.py` roda o mesmo experimento direto no app, sem preencher o formulário por toques. `livo_teste.py` continua valendo e não mudou.

O script grava a fila de execuções no app (`files/bancada/fila.json`, por `adb shell run-as`) e abre a rota de desenvolvimento `livonative://dev/bancada`, que executa a fila e mostra o andamento. Em cada execução, o app:

1. monta a crise a partir de `registro.json` como o formulário faria e a converte com `crisisToMigraineStructured`;
2. chama `complementFromTextOnDevice` com `relato.txt` (com espaços simples, como o texto colado): carrega o modelo, monta o prompt, roda a inferência com prefill completo, aplica o sanitizer e descarrega o contexto, inclusive em caso de falha. Nada é reaproveitado entre repetições, nem o contexto nem o cache KV. Só os pesos continuam baixados no aparelho;
3. aplica `mergeAiResultIntoCrisis` e grava `relatorio_mesclado.json`.

Os arquivos de cada execução e a medição (RAM, memória gráfica e temperatura, da carga ao fim da inferência) são os mesmos do fluxo da tela. Isso não é uma "partida a frio" do aparelho: o cache de arquivos do Android não é limpo.

```bash
cd livo/benchmarks/scripts
# 1. Validação: a mesma combinação pela tela e pela bancada; compara entrada e mesclagem
python3 livo_teste_bancada.py --validar --modelos gemma-3-1b --prompts A.2 --entradas exemplo-04
# 2. Piloto (subconjunto) para estimar o tempo
python3 livo_teste_bancada.py --modelos gemma-3-1b qwen2.5-1.5b --prompts A.2 --entradas exemplo-01 \
    --repeticoes 2 --saida ../output/piloto-bancada
# 3. Série completa: 4 modelos x A.2/A.3/A.4 x todas as entradas x 5, um processo por celular
python3 livo_teste_bancada.py --serial <serial-1>
python3 livo_teste_bancada.py --serial <serial-2>     # em outro terminal, em paralelo
```

| Opção | Padrão |
|---|---|
| `--modelos`, `--prompts`, `--entradas` | todos, ou os do `plano.json` de uma série retomada |
| `--repeticoes` | `5` |
| `--serial` | o único celular conectado (ou `ANDROID_SERIAL`) |
| `--saida` | `output/bancada-<serial>/` (validação: `output/validacao-bancada-<serial>/`) |
| `--pausa` | `0` s entre execuções (fica no `plano.json`) |
| `--timeout` | `1800` s por execução |
| `--metro` | `http://localhost:8081`, usado só se o app precisar ser aberto |
| `--status`, `--parar`, `--estimar`, `--gerar-csv` | estado no celular; parar depois da execução em curso; estimativa a partir de `--saida`; só o CSV |

- Requisitos: build de desenvolvimento com o JS desta versão (o Metro precisa servir a rota `app/dev/bancada.tsx`), usuário logado e tela desbloqueada no início. A tela fica ligada durante a série (`svc power stayon usb`); o valor anterior é devolvido no fim.
- Ordem embaralhada com semente em `plano.json`, que guarda também os fatores, o celular e a pausa. Ctrl+C pede a parada: o celular termina a execução em curso e para. Na próxima rodada, o script copia o que ficou pronto e continua sem repetir execuções concluídas.
- Mudar os fatores numa pasta que já tem série dá erro: use outra `--saida` (ex.: piloto e série completa em pastas separadas).
- Se o app travar ou passar do `--timeout`, o script encerra o app, registra a falha da execução em curso e segue com o restante. Falhas não são refeitas na mesma rodada, como em `livo_teste.py`.
- `lotes.jsonl` lista as filas enviadas. Em `execucoes.jsonl` e `falhas.log`, `lote` e `indice` identificam o resultado no celular, e `duracao_ms` é o tempo da execução no app.
- Na validação, as duas execuções gravam também `relatorio_preenchido.json`, `texto_digitado.txt` e `entrada_modelo.json`, e a bancada grava `conferencia_mesclagem.json`: a mesclagem da bancada aplicada à saída sanitizada do fluxo da tela. O resultado vai para `validacao.json`.
- Sem as telas, as execuções ficam seguidas, e o aparelho pode esquentar mais que no fluxo da tela. A temperatura entra no CSV como antes. `--pausa` acrescenta uma espera fixa entre execuções, se for preciso.

## Entradas

Uma pasta por relato em `entradas/`:

- `relato.txt`: texto colado no campo de detalhes.
- `registro.json`: formulário preenchido antes da IA. `intensidade_dor` é obrigatória.
- `registroUnificado.json`: resultado esperado (gabarito).

## Saída

`output/<modelo>_<prompt>/<entrada>/run_.../`:

- `configuracao.json`: prompt, modelo e parâmetros usados.
- `<modelo>.txt`: resposta bruta do modelo.
- `saida_sanitizada.json`: resposta depois do sanitizer.
- `relatorio_mesclado.json`: crise depois da mesclagem.
- `metricas.json`: tempos, tokens, RAM, temperatura.
- `entrada_usada/`: cópia da entrada.

Em cada pasta de série (a raiz de `--saida`):

- `plano.json`: semente da ordem.
- `execucoes.jsonl`: uma linha por execução concluída (repetição, tentativa, celular).
- `falhas.log`: uma linha por tentativa que falhou.

`output/` fica fora do Git. Apague ou mova `output/` antes de uma série nova, senão o que já existe conta como feito.

## CSV consolidado

`output/resultados.csv`: uma linha por tentativa, de todas as séries em `output/`. É gerado ao fim de cada série e pode ser regenerado sem rodar o modelo:

```bash
python3 livo_teste.py --gerar-csv                    # output/resultados.csv
python3 livo_teste.py --gerar-csv --saida <pasta>    # <pasta>/resultados.csv
```

O arquivo é sempre reescrito do zero: regenerar não duplica linhas. Valores ausentes ficam em branco; booleanos são `true`/`false`.

### Identificação

| Coluna | Conteúdo |
|---|---|
| `serie` | pasta da série relativa a `output/` (`.` para a raiz) |
| `dispositivo_id` | número de série do celular (`adb get-serialno`); em branco nas séries antigas |
| `dispositivo_modelo` | `ro.product.model` do celular; em branco nas séries antigas |
| `modelo_llm`, `prompt`, `entrada` | combinação |
| `repeticao` | número da repetição (1 a N) da combinação |
| `tentativa` | número da tentativa dentro da repetição; uma falha seguida de sucesso é tentativa 1 e 2 da mesma repetição |
| `pasta_execucao` | pasta da execução relativa a `output/`; em branco nas falhas |
| `inicio_analise` | início da análise no app (do nome da pasta) |
| `falha_registrada_em` | quando a falha foi registrada |
| `status_execucao` | `concluida` ou `falha` |
| `motivo_falha` | mensagem da falha |

`repeticao` e `tentativa` vêm de `execucoes.jsonl`/`falhas.log`. Nas séries antigas sem esses campos, mas com `plano.json`, seguem a regra do script: repetição = concluídas anteriores + 1; tentativa = ordem cronológica dentro da repetição. Sem `plano.json`, ficam em branco.

### Modelo e hardware

| Coluna | Conteúdo |
|---|---|
| `json_valido` | `true` se a resposta bruta tem um objeto JSON válido (texto inteiro, sem as cercas ```` ```json ```` ou o primeiro `{...}` balanceado), sem reparos; `false` se a resposta existe mas é inválida (vírgula final, comentário, texto solto); em branco se a resposta bruta não foi capturada |
| `latencia_prefill_ms` | avaliação do prompt (`timings.prompt_ms`) |
| `latencia_decode_ms` | tempo de geração (`timings.predicted_ms`) |
| `vazao_tokens_por_segundo` | tokens gerados por segundo no decode |
| `rodou_em_gpu` | `backend.gpu` de `metricas.json` |
| `pico_ram_mb` | pico de `VmRSS` na inferência |
| `pico_gpu_graphics_mb` | pico de "Graphics" do Android (`Debug.getMemoryInfo`, a mesma linha do `dumpsys meminfo`) na inferência; só quando `rodou_em_gpu` é `true` |
| `temperatura_cpu_max_c`, `temperatura_gpu_max_c`, `temperatura_bateria_max_c` | máximas na inferência |

O tempo de carga do modelo (`tempo_carregamento_ms`) fica no `metricas.json` de cada execução da bancada.

Cada métrica de hardware tem uma coluna `status_<métrica>`:

| Status | Quando |
|---|---|
| `medido` | há valor (inclusive zero medido) |
| `nao_se_aplica` | memória gráfica com `rodou_em_gpu = false`; qualquer métrica numa linha de falha |
| `indisponivel` | `metricas.json` sem coletor; ou nenhuma zona térmica de CPU/GPU legível; ou sem temperatura de bateria no início e no fim |
| `sem_amostras` | zero amostras numa fase mais curta que o intervalo de coleta (100 ms RAM, 500 ms demais) |
| `falha_coleta` | zero amostras numa fase mais longa que o intervalo, ou sensor existente sem leitura |
| `desconhecido` | coletor devolveu nada, ou os arquivos não permitem distinguir a causa |

### Qualidade do registro final

Compara o gabarito (`entrada_usada/registroUnificado.json`) com o registro salvo (`relatorio_mesclado.json`).

Campos avaliados (11): `intensidade_dor`, `localizacao`, `lado`, os 6 sintomas (`nausea`, `vomito`, `fotofobia`, `fonofobia`, `aura`, `tontura`), `medicamentos_tomados` e `fatores_desencadeantes`. `qualidade_dor`, `inicio_estimado`, `nivel_incapacidade`, `resumo` e `sintomas_associados.outros` não existem no registro final e ficam fora.

Textos são comparados sem diferença de maiúsculas, acentos e espaços. Em medicamentos, `nenhum` vale como lista vazia dos dois lados.

| Coluna | Conteúdo |
|---|---|
| `acerto_<campo>`, `acerto_sintomas_<sintoma>` | `true` se o valor final é igual ao esperado |
| `resultado_<campo>` | `correto`; `omissao` (esperado com valor, final vazio); `invencao` (esperado vazio, final com valor); `divergente` (os dois com valor, diferentes) |
| `resultado_sintomas_<sintoma>` | `correto`; `omissao` (esperado presente, final ausente); `invencao` (esperado ausente, final presente) |
| `acerto_<lista>` | `true` se os itens são iguais |
| `ausentes_<lista>` | itens esperados que faltam no final |
| `extras_<lista>` | itens no final sem respaldo no gabarito |

### Taxas

| Coluna | Numerador | Denominador |
|---|---|---|
| `taxa_acerto` | `total_acertos`: campos com acerto | `campos_avaliados` (11) |
| `taxa_omissoes` | `total_omissoes`: escalares e sintomas com `omissao` + itens ausentes | `unidades_esperadas`: escalares com valor esperado + sintomas esperados presentes + itens esperados nas listas |
| `taxa_invencoes` | `total_invencoes`: escalares e sintomas com `invencao` + itens extras | `unidades_reportadas`: escalares com valor final + sintomas presentes no final + itens finais nas listas |
| `taxa_divergencias` | `total_divergencias`: escalares `divergente` | `escalares_esperados`: escalares com valor esperado |

Com denominador zero, a taxa fica em branco. Um escalar divergente conta em `unidades_esperadas` e `unidades_reportadas`, mas não como omissão nem invenção. Diferença de redação em listas de texto livre (ex.: "dormi pouco" × "dormir pouco") conta como item ausente + item extra.
