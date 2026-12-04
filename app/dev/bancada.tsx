import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Text from '@/components/ui/Text';
import { bancada, lerEstadoGravado, lerFila, type EstadoBancada } from '@/services/onDeviceBench';

// Rota interna de desenvolvimento: livonative://dev/bancada?lote=<id>
// Aberta pelo script benchmarks/scripts/livo_teste_bancada.py, inicia a fila gravada em
// files/bancada/fila.json e mostra o andamento. A execução continua se a pessoa sair da tela.
// Fora do modo de desenvolvimento, não faz nada.

function duracao(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

export default function BancadaScreen() {
  const { lote } = useLocalSearchParams<{ lote?: string }>();
  const [estado, setEstado] = useState<EstadoBancada>(() =>
    bancada.estaRodando() ? bancada.obterEstado() : lerEstadoGravado() ?? bancada.obterEstado(),
  );
  const [agora, setAgora] = useState(Date.now());

  useEffect(() => bancada.assinar(setEstado), []);

  useEffect(() => {
    const relogio = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(relogio);
  }, []);

  useEffect(() => {
    if (__DEV__ && lote) void bancada.iniciar(lote);
  }, [lote]);

  if (!__DEV__) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas px-gutter">
        <Stack.Screen options={{ title: 'Bancada' }} />
        <Text>A bancada só existe no build de desenvolvimento.</Text>
      </View>
    );
  }

  let filaGravada: string;
  try {
    const fila = lerFila();
    filaGravada = fila ? `${fila.lote} (${fila.execucoes.length} execuções)` : 'nenhuma';
  } catch (e) {
    filaGravada = e instanceof Error ? e.message : String(e);
  }
  const rodando = bancada.estaRodando();

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-gutter py-6">
      <Stack.Screen options={{ title: 'Bancada do LLM local' }} />
      <Card>
        <View className="gap-1">
          <Text weight="semibold">Status: {estado.status}</Text>
          <Text tone="muted">Fila gravada: {filaGravada}</Text>
          <Text tone="muted">Lote em curso: {estado.lote ?? '—'}</Text>
          <Text>
            {estado.feitas}/{estado.total} terminadas · {estado.falhas} falha(s)
          </Text>
          {estado.item ? (
            <Text>
              #{estado.indice}: {estado.item} — {estado.fase ?? ''}
              {estado.inicio_execucao_ms ? ` (${duracao(agora - estado.inicio_execucao_ms)})` : ''}
            </Text>
          ) : estado.fase ? (
            <Text>{estado.fase}</Text>
          ) : null}
          {estado.mensagem ? <Text tone="muted">{estado.mensagem}</Text> : null}
        </View>
      </Card>

      <View className="flex-row gap-3">
        <Button title="Iniciar/retomar fila" onPress={() => void bancada.retomar()} disabled={rodando} />
        <Button title="Parar após a atual" variant="ghost" onPress={() => bancada.pedirParada()} disabled={!rodando} />
      </View>

      {estado.ultimos.length > 0 ? (
        <Card>
          <View className="gap-1">
            <Text weight="semibold">Últimas execuções</Text>
            {estado.ultimos.map((u) => (
              <Text key={u.indice} tone={u.status === 'falha' ? 'danger' : undefined}>
                #{u.indice} {u.item}: {u.status} em {duracao(u.duracao_ms)}
                {u.erro ? ` — ${u.erro}` : ''}
              </Text>
            ))}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}
