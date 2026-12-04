import { bancoDoUsuario } from '@/db/owner';
import { getSyncValue, setSyncValue } from '@/db/syncState';
import { setupRepository, type SetupBaseline } from '@/repositories';

// As respostas do setup não têm tela de edição, então o cache local vale até a próxima
// instalação; só buscamos no servidor quando ainda não há cópia no aparelho.
async function lerCache(): Promise<SetupBaseline | null> {
  try {
    const db = await bancoDoUsuario();
    const texto = await getSyncValue('setupBaseline', db);
    return texto ? (JSON.parse(texto) as SetupBaseline) : null;
  } catch {
    return null;
  }
}

async function gravarCache(baseline: SetupBaseline): Promise<void> {
  try {
    const db = await bancoDoUsuario();
    await setSyncValue('setupBaseline', JSON.stringify(baseline), db);
  } catch {
    // sem cache o Insights só busca de novo na próxima abertura
  }
}

export async function loadSetupBaseline(): Promise<SetupBaseline | null> {
  const emCache = await lerCache();
  if (emCache) return emCache;

  try {
    const baseline = await setupRepository.getBaseline();
    if (baseline.faixaFrequencia !== null || baseline.horasSonoBase !== null) {
      await gravarCache(baseline);
    }
    return baseline;
  } catch {
    return null;
  }
}
