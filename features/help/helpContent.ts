type FaqItem = { id: string; question: string; answer: string };
type HelpCategory = { id: string; title: string; items: FaqItem[] };

export const FAQ: HelpCategory[] = [
  {
    id: 'account', title: 'Conta e primeiros passos', items: [
      { id: 'confirm-email', question: 'Por que preciso confirmar meu e-mail?', answer: 'Se o Livo pedir confirmação ao criar a conta, abra o e-mail de verificação. Depois, volte ao Livo e toque em Entrar.' },
      { id: 'setup', question: 'Para que servem as perguntas do começo?', answer: 'Elas ajudam o Livo a entender melhor sua rotina e suas crises. Algumas respostas também são usadas para personalizar informações e sugestões no aplicativo.' },
    ],
  },
  {
    id: 'crises', title: 'Registro e acompanhamento de crises', items: [
      { id: 'start', question: 'Tocar em Registrar crise já cria uma crise?', answer: 'Não. Esse botão abre o formulário para você informar os detalhes. Depois da confirmação, a crise passa a aparecer na área de acompanhamento.' },
      { id: 'phase', question: 'O que é uma fase?', answer: 'Uma fase é uma mudança dentro da mesma crise. Use Registrar nova fase quando a dor, os sintomas ou outras informações mudarem.' },
      { id: 'finish', question: 'Qual é a diferença entre definir o fim e finalizar?', answer: 'Definir hora de fim registra quando a crise terminou. Finalizar crise confirma o registro e envia a crise para o Histórico.' },
      { id: 'edit', question: 'Posso corrigir uma crise?', answer: 'Enquanto a crise estiver em acompanhamento, use Editar nos dados disponíveis. Depois de finalizada, ela pode ser consultada pelo Histórico.' },
      { id: 'draft', question: 'O que acontece se eu sair do formulário?', answer: 'O Livo pode guardar um rascunho enquanto você preenche. Se escolher Sair sem salvar, esse rascunho é descartado.' },
      { id: 'optional', question: 'E se eu não souber responder tudo?', answer: 'Preencha o que souber. Algumas informações podem ser deixadas sem resposta. A intensidade da dor é necessária para continuar o registro.' },
      { id: 'medicine', question: 'Onde coloco um remédio que não está na lista?', answer: 'Na etapa de medicamentos, digite o nome no campo disponível e use Adicionar medicamento.' },
    ],
  },
  {
    id: 'daily-history', title: 'Registro do dia e Histórico', items: [
      { id: 'daily-entry', question: 'Como registro meu dia sem abrir uma crise?', answer: 'Na tela Início, escolha como está se sentindo ou escreva um relato e toque em Enviar. Água e sono podem ser registrados pelos seus próprios controles.' },
      { id: 'voice', question: 'Gravar por voz já envia meu relato?', answer: 'Não. Ao terminar a gravação, o texto aparece no campo Relato. Você pode revisar e editar antes de tocar em Enviar.' },
      { id: 'find-date', question: 'Como encontro uma crise ou evento de outro dia?', answer: 'Abra Histórico, escolha o mês e depois toque no dia desejado. Os registros daquele dia serão mostrados abaixo.' },
    ],
  },
  {
    id: 'insights', title: 'Insights e análise', items: [
      { id: 'trend', question: 'O que Tendência compara?', answer: 'Toque no cartão Tendência para ver quais períodos estão sendo comparados. O Livo mostra os últimos 30 dias e a referência utilizada.' },
      { id: 'missing-summary', question: 'Por que alguns resumos não aparecem?', answer: 'Algumas informações só aparecem quando existem registros suficientes para serem mostrados.' },
      { id: 'analysis', question: 'Como funciona a análise em Insights?', answer: 'Quando essa função estiver disponível, o Livo usa informações das suas crises para gerar um resumo. Essa análise pode precisar de conexão com o serviço.' },
      { id: 'local-ai', question: 'Como funciona a opção de IA local na crise?', answer: 'Quando disponível, essa opção processa o relato no próprio aparelho. O primeiro uso pode precisar baixar arquivos. Sempre confira as informações preenchidas depois da análise.' },
    ],
  },
  {
    id: 'data', title: 'Exportação, sincronização e uso offline', items: [
      { id: 'pdf', question: 'Como gero um PDF?', answer: 'Abra Perfil, toque em Exportar dados e escolha o período. Quando terminar, o Livo abre as opções de compartilhamento do aparelho.' },
      { id: 'offline-record', question: 'Posso registrar sem internet?', answer: 'Quando o acesso ao app e o armazenamento local estão disponíveis, registros podem ficar guardados no aparelho para serem enviados depois. Consulte Sincronização em Configurações para verificar pendências.' },
      { id: 'offline-login', question: 'Por que o Livo pediu login sem internet?', answer: 'O acesso offline depende de uma sessão já validada anteriormente. Se o aplicativo pedir um novo login, conecte-se à internet.' },
      { id: 'wipe', question: 'O que acontece se eu apagar os dados deste aparelho?', answer: 'Essa ação remove dados armazenados localmente. Leia com atenção os avisos antes de confirmar, principalmente se houver registros ainda não sincronizados.' },
    ],
  },
  {
    id: 'preferences', title: 'Segurança, lembretes e acessibilidade', items: [
      { id: 'applock', question: 'Como uso PIN ou biometria no Livo?', answer: 'Abra Perfil e depois Segurança. O PIN protege o acesso local ao aplicativo. Se a biometria estiver disponível, ela pode ser ativada mantendo o PIN como alternativa.' },
      { id: 'pin', question: 'O PIN do Livo é minha senha da conta?', answer: 'Não. O PIN protege o acesso ao aplicativo neste aparelho. A senha da sua conta continua sendo usada para login.' },
      { id: 'password', question: 'Onde troco minha senha da conta?', answer: 'Em Perfil, abra Configurações e toque em Alterar senha.' },
      { id: 'appearance', question: 'Como mudo letra, contraste ou cores?', answer: 'Abra Perfil e toque em Aparência. Lá você pode ajustar texto, contraste e opções de visão de cores.' },
      { id: 'reminders', question: 'Como configuro lembretes?', answer: 'Abra Perfil e toque em Lembretes. Ative os avisos, escolha o horário e a frequência e permita notificações quando o aparelho solicitar.' },
    ],
  },
];

export const getFaqCategory = (id: string) => FAQ.find((category) => category.id === id);

type TutorialStep = { id: string; target: string; title: string; instruction: string; tooltipGap?: number };
export type TutorialPage = 'home' | 'record' | 'active' | 'history' | 'insights';

export const RECORD_TUTORIAL_STEPS = [
  { id: 'record-time-start', formStep: 1, target: 'Hora de início', title: 'Hora de início', instruction: 'Informe quando a dor começou.', tooltipGap: 8 },
  { id: 'record-time-end', formStep: 1, target: 'Hora de fim', title: 'Hora de fim', instruction: 'Informe quando a dor passou. Se continuar, escolha “Ainda em curso”.', tooltipGap: 8 },
  { id: 'record-intensity', formStep: 2, target: 'Escala de intensidade', title: 'Intensidade', instruction: 'Escolha o nível que melhor representa sua dor.' },
  { id: 'record-location', formStep: 3, target: 'Região e lado da dor', title: 'Localização', instruction: 'Informe onde está a dor e o lado, se souber.' },
  { id: 'record-symptoms', formStep: 4, target: 'Lista de sintomas', title: 'Sintomas', instruction: 'Selecione os sintomas que você está sentindo.' },
  { id: 'record-medication', formStep: 5, target: 'Lista e campo de medicamentos', title: 'Medicamentos', instruction: 'Selecione o medicamento que tomou ou adicione outro pelo nome.' },
] as const satisfies readonly (TutorialStep & { formStep: 1 | 2 | 3 | 4 | 5 })[];

export const PAGE_TUTORIALS: Record<TutorialPage, readonly TutorialStep[]> = {
  home: [
    { id: 'home-mood', target: 'Como você está agora?', title: 'Como você está?', instruction: 'Escolha a opção que melhor representa como você está se sentindo agora.' },
    { id: 'home-note', target: 'Relato', title: 'Conte como foi seu dia', instruction: 'Você pode escrever um relato ou usar o microfone para falar.' },
    { id: 'home-send', target: 'Enviar', title: 'Guardar seu registro', instruction: 'Quando terminar, toque em Enviar para salvar o registro do dia.' },
    { id: 'home-habits', target: 'Água e Sono', title: 'Água e sono', instruction: 'Use estes atalhos para registrar sua hidratação e seu sono.' },
    { id: 'home-crisis', target: 'Registrar crise', title: 'Registrar uma crise', instruction: 'Use este botão quando quiser registrar uma crise de enxaqueca.' },
    { id: 'home-tabs', target: 'Botão central da barra inferior', title: 'Acompanhar uma crise', instruction: 'Use o botão central para acompanhar uma crise que está em andamento.' },
    { id: 'home-history', target: 'Aba Histórico', title: 'Veja seus registros', instruction: 'Abra o Histórico para consultar crises e registros de outros dias.' },
    { id: 'home-insights', target: 'Aba Insights', title: 'Entenda seus registros', instruction: 'Abra Insights para acompanhar resumos e padrões dos seus registros.' },
    { id: 'home-profile', target: 'Aba Perfil', title: 'Perfil e configurações', instruction: 'No Perfil você encontra exportação, aparência, lembretes, segurança e outras configurações.' },
  ],
  record: RECORD_TUTORIAL_STEPS,
  active: [
    { id: 'active-edit', target: 'Editar na fase atual', title: 'Editar fase atual', instruction: 'Use Editar para corrigir as informações da fase atual.' },
    { id: 'active-phase', target: 'Registrar nova fase', title: 'Registrar nova fase', instruction: 'Registre uma nova fase quando alguma característica da mesma crise mudar.' },
    { id: 'active-end', target: 'Controle da hora de fim', title: 'Definir hora de fim', instruction: 'Use este controle para informar ou remover a hora de fim.' },
    { id: 'active-finish', target: 'Finalizar', title: 'Finalizar crise', instruction: 'Finalizar confirma o registro e envia a crise para o Histórico.' },
  ],
  history: [
    { id: 'history-month', target: 'Mês e setas do calendário', title: 'Escolha o mês', instruction: 'Use as setas para mudar de mês.' },
    { id: 'history-day', target: 'Dias do calendário', title: 'Escolha um dia', instruction: 'Toque em um dia para ver suas crises e outros registros abaixo.' },
    { id: 'history-summary', target: 'Resumo do mês', title: 'Resumo do mês', instruction: 'Veja o total de crises, os dias afetados e a intensidade média, quando disponível.' },
  ],
  insights: [
    { id: 'insights-frequency', target: 'Média de crises / mês', title: 'Média de crises', instruction: 'Mostra quantas crises você teve, em média, por mês no período analisado.' },
    { id: 'insights-intensity', target: 'Intensidade média', title: 'Intensidade média', instruction: 'Mostra a intensidade média registrada nas suas crises.' },
    { id: 'insights-duration', target: 'Duração média', title: 'Duração média', instruction: 'Mostra quanto tempo suas crises duraram, em média.' },
    { id: 'insights-trend', target: 'Cartão Tendência', title: 'Tendência', instruction: 'Ajuda a acompanhar se a frequência das crises está aumentando, diminuindo ou permanecendo estável.' },
    { id: 'insights-factors', target: 'Fator mais registrado', title: 'Fatores registrados', instruction: 'Aqui aparecem fatores que foram registrados junto às suas crises.' },
    { id: 'insights-symptoms', target: 'Sintomas comuns', title: 'Sintomas comuns', instruction: 'Mostra os sintomas que aparecem com mais frequência nos seus registros.' },
    { id: 'insights-medications', target: 'Medicamentos', title: 'Medicamentos registrados', instruction: 'Mostra os medicamentos que aparecem com mais frequência nas suas crises.' },
  ],
};

export const TUTORIAL_STEPS = PAGE_TUTORIALS.home;

export const VOICE_HELP = {
  title: 'Como gravar um relato?',
  items: [
    'Toque no microfone para começar.',
    'Toque novamente para parar.',
    'Revise o texto e toque em Enviar.',
  ],
};

export const TREND_HELP_TITLE = 'Entendendo a tendência';
