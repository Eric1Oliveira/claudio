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

  function draw() {
    const me = link.me; const app = installState();
    if (!me) { mount(node, h('div', { class: 'row muted' }, h('span', { class: 'spinner' }), 'Buscando no PC…')); return; }
    mount(node, eyebrow('Este celular'), h('div', { class: 'panel set-panel' },
      h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', `Conectado como ${me.name}`), h('div', { class: 'hint' }, me.headless ? 'O PC está na tela de senha. O CLAUDIO funciona normalmente daqui.' : 'O CLAUDIO está aberto no PC.', ` Versão ${me.version}.`))),
      notices(),
      app === 'instalado' ? null : h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Colocar na tela inicial'), h('div', { class: 'hint' }, app === 'pronto' ? 'Abre em tela cheia, como um aplicativo.' : 'No menu do Chrome (⋮), toque em "Adicionar à tela inicial".')), app === 'pronto' ? btn('Adicionar', { size: 'sm', onClick: act(install) }) : null)),
    eyebrow('Ligar o PC'), h('div', { class: 'panel set-panel' },
      h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', me.wakeUrl ? 'Pronto para ligar daqui' : 'Ainda não configurado'), h('div', { class: 'hint' }, me.wakeUrl ? 'Se o PC estiver desligado quando você abrir o CLAUDIO, o botão "Ligar o PC" aparece sozinho.' : 'No PC, abra Configurações › Celular e siga a parte "Ligar o PC de longe".')))),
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
