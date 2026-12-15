// Configurações › Celular, vista do próprio celular: avisos, tela inicial e conexão com o PC.
import { h, icon, btn, mount, checkRow, confirmDialog, toast, eyebrow } from '../ui.js';
import { link, onLink, refreshMe, invoke, leave as unpair, enablePush, disablePush, pushState, install, installState } from './link.js';

export default function phoneSettings() {
  const node = h('div', { class: 'stack' });
  const act = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message, 'err', 6000); } draw(); };

  function notices() {
    const st = pushState();
    if (st === 'sem-suporte') return h('div', { class: 'note' }, icon('info'), h('div', 'Este navegador não recebe avisos. Abra o CLAUDIO no Chrome.'));
    if (st === 'bloqueado') return h('div', { class: 'note warn' }, icon('alert'), h('div', 'Os avisos estão bloqueados para o CLAUDIO. Toque no cadeado do navegador, abra as permissões e libere "Notificações".'));
    return [checkRow('Avisar neste celular', 'Quando o Claude terminar, perguntar algo ou parar com erro e você não estiver usando o PC.', st === 'ligado', act(st === 'ligado' ? disablePush : enablePush)),
      st === 'ligado' ? h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Não está chegando?'), h('div', { class: 'hint' }, 'Nas configurações do Android, abra Apps › Chrome › Bateria e escolha "Sem restrições".')),
        btn('Testar', { size: 'sm', icon: 'bell', onClick: act(async () => { if (!(await invoke('phone:testPush'))) throw new Error('O aviso não saiu. Desligue e ligue os avisos neste celular.'); toast('Aviso enviado'); }) })) : null];
  }

  // Quem confirma precisa saber o que para: tarefas do Claude e programas abertos no PC.
  async function powerOff() {
    const running = await invoke('run:active').catch(() => []);
    const work = running.length ? `O Claude está trabalhando em ${running.length === 1 ? 'uma tarefa' : `${running.length} tarefas`}. Ela${running.length === 1 ? '' : 's'} para${running.length === 1 ? '' : 'm'} agora e dá para continuar quando o PC voltar. ` : '';
    const back = link.me.wakeUrl ? 'Para ligar de novo, use o botão "Ligar o PC".' : 'Sem a Alexa configurada, ele só liga de novo em casa.';
    if (!(await confirmDialog({ title: 'Desligar o PC?', message: `${work}Programas abertos no PC são fechados sem salvar. ${back}`, confirmLabel: 'Desligar', danger: true }))) return;
    const seconds = await invoke('system:shutdown');
    toast(`O PC desliga em ${seconds} segundos.`, 'ok', 6000);
  }

  function draw() {
    const me = link.me; const app = installState();
    if (!me) { mount(node, h('div', { class: 'row muted' }, h('span', { class: 'spinner' }), 'Buscando no PC…')); return; }
    mount(node, eyebrow('Este celular'), h('div', { class: 'panel set-panel' },
      h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', `Conectado como ${me.name}`), h('div', { class: 'hint' }, me.headless ? 'O PC está na tela de senha. O CLAUDIO funciona normalmente daqui.' : 'O CLAUDIO está aberto no PC.', ` Versão ${me.version}.`))),
      notices(),
      app === 'instalado' ? null : h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Colocar na tela inicial'), h('div', { class: 'hint' }, app === 'pronto' ? 'Abre em tela cheia, como um aplicativo.' : 'No menu do Chrome (⋮), toque em "Adicionar à tela inicial".')), app === 'pronto' ? btn('Adicionar', { size: 'sm', onClick: act(install) }) : null)),
    eyebrow('Ligar e desligar o PC'), h('div', { class: 'panel set-panel' },
      h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', me.wakeUrl ? 'Pronto para ligar daqui' : 'Ligar daqui ainda não está configurado'), h('div', { class: 'hint' }, me.wakeUrl ? 'Com o PC desligado, abra o CLAUDIO: o botão "Ligar o PC" aparece na tela.' : 'No PC, abra Configurações › Celular e siga a parte "Ensine a Alexa a ligar o PC".'))),
      h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Desligar o PC'), h('div', { class: 'hint' }, 'Desliga em 15 segundos. Funciona também com o PC na tela de senha.')), btn('Desligar', { size: 'sm', kind: 'danger', onClick: act(powerOff) }))),
    eyebrow('Conexão'), h('div', { class: 'panel set-panel' },
      h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Desconectar este celular'), h('div', { class: 'hint' }, 'Para voltar, será preciso ler um novo código no PC.')), btn('Desconectar', { size: 'sm', kind: 'danger', onClick: async () => {
        if (await confirmDialog({ title: 'Desconectar este celular?', message: 'Ele deixa de abrir o CLAUDIO até você ler um novo código no PC.', confirmLabel: 'Desconectar', danger: true })) unpair();
      } }))));
  }

  const off = onLink((state) => { if (state === 'ok') refreshMe().then(draw).catch(() => {}); });
  document.addEventListener('claudio-install', draw);
  draw(); refreshMe().then(draw).catch(() => {});
  return { node, leave: () => { off(); document.removeEventListener('claudio-install', draw); } };
}
