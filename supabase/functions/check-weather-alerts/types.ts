export interface UsuarioLocalizacaoElegivel {
  userId: number;
  latitude: number;
  longitude: number;
  updatedAt: string;
}

export interface GrupoGeografico {
  chave: string;
  latitude: number;
  longitude: number;
  usuarios: UsuarioLocalizacaoElegivel[];
}

export type ResultadoOpenMeteo =
  | {
      ok: true;
      sensacaoTermica: number;
      consultadoEm: string;
    }
  | {
      ok: false;
      erro: string;
      statusHttp?: number;
      consultadoEm: string;
    };

export interface ResultadoClimaticoUsuario {
  userId: number;
  grupoChave: string;
  sensacaoTermica: number | null;
  consultadoEm: string;
  situacao: 'sucesso' | 'falha';
  erro?: string;
}

export interface ResultadoElegiveis {
  elegiveis: UsuarioLocalizacaoElegivel[];
  descartadosSemLocalizacao: number;
  descartadosLocalizacaoExpirada: number;
}

export interface DispositivoPushAtivo {
  id: string;
  userId: number;
  expoPushToken: string;
}

export interface TicketRegistrado {
  ticketId: string;
  deviceId: string;
}

export interface AlertaAceitoPendenteReceipt {
  id: string;
  tickets: TicketRegistrado[];
}

export type StatusHistoricoAlerta = 'pendente' | 'aceito' | 'entregue' | 'falhou';

export interface MensagemExpoPush {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  channelId: string;
  data: {
    tipo: string;
  };
}

export type TicketExpoPush =
  | {
      status: 'ok';
      id: string;
    }
  | {
      status: 'error';
      message?: string;
      details?: {
        error?: string;
      };
    };

export type ReceiptExpoPush =
  | {
      status: 'ok';
    }
  | {
      status: 'error';
      message?: string;
      details?: {
        error?: string;
      };
    };

export interface ResultadoEnvioUsuario {
  userId: number;
  acao: 'enviado' | 'bloqueado_24h' | 'sem_token' | 'abaixo_limiar' | 'falha_clima' | 'falha_envio';
  ticketsAceitos: number;
  tokensDesativados: number;
}

export interface ResumoReceipts {
  alertasVerificados: number;
  confirmadosEntregues: number;
  marcadosFalhos: number;
  tokensDesativados: number;
}

export interface ResumoExecucaoClima {
  executadoEm: string;
  limiarSensacaoTermicaC: number;
  totalUsuariosElegiveis: number;
  totalDescartadosSemLocalizacao: number;
  totalDescartadosLocalizacaoExpirada: number;
  totalGruposConsultados: number;
  totalAlertasEnviados: number;
  totalTokensDesativados: number;
  receipts: ResumoReceipts;
  resultados: ResultadoClimaticoUsuario[];
  envios: ResultadoEnvioUsuario[];
}
