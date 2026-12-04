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

Também em `output/`:

- `plano.json`: semente da ordem.
- `falhas.log`: execuções que falharam.

`output/` fica fora do Git. Apague ou mova `output/` antes de uma série nova, senão o que já existe conta como feito.
