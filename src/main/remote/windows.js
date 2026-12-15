'use strict';
// O lado do Windows para ligar e desligar de longe: placa de rede, inicialização rápida e a tarefa que sobe o
// CLAUDIO na tela de senha. A senha é digitada na janela do próprio Windows e vai direto para o Agendador de Tarefas.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const TASK = 'CLAUDIO na tela de senha';
const q = (text) => `'${String(text).replace(/'/g, "''")}'`; // texto literal no PowerShell
const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');

function powershell(script, timeout = 20000) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(`$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`)],
      { windowsHide: true, timeout, maxBuffer: 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(String(out).trim())));
  });
}

// Placa física por onde sai a internet: é o endereço dela que a Alexa precisa.
const NIC = `$nic = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | ForEach-Object { Get-NetAdapter -InterfaceIndex $_.ifIndex -ErrorAction SilentlyContinue } | Where-Object { $_.HardwareInterface -and $_.Status -eq 'Up' } | Select-Object -First 1`;

async function status() {
  const out = await powershell(`${NIC}
$magic = if ($nic) { Get-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword '*WakeOnMagicPacket' -ErrorAction SilentlyContinue } else { $null }
$fast = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power' -ErrorAction SilentlyContinue).HiberbootEnabled
$task = Get-ScheduledTask -TaskName ${q(TASK)} -ErrorAction SilentlyContinue
@{ mac = if ($nic) { $nic.MacAddress } else { '' }; adapter = if ($nic) { $nic.InterfaceDescription } else { '' }; wired = [bool]($nic -and $nic.MediaType -eq '802.3'); magic = [bool]($magic -and "$($magic.RegistryValue)" -eq '1');
   fastStartup = [bool]($fast -eq 1); task = [bool]$task; taskPath = if ($task) { "$($task.Actions[0].Arguments)" } else { '' } } | ConvertTo-Json -Compress`);
  const s = JSON.parse(out);
  return { ...s, mac: s.mac.replace(/-/g, ':'), taskCurrent: s.task && s.taskPath.includes(process.execPath) };
}

// O Windows abre o CLAUDIO em modo Node, sem janela. O cmd só existe para definir a variável que liga esse modo.
const taskArguments = ({ exe, script, dataDir }) => `/d /s /c "set ELECTRON_RUN_AS_NODE=1&& "${exe}" "${script}" "--data=${dataDir}""`;

function prepareScript({ exe, script, dataDir, user, result }) {
  return `
$ErrorActionPreference = 'Stop'
$r = @{ ok = $false; error = '' }
try {
  Write-Host 'CLAUDIO: preparando este PC para ser ligado de longe...'
  Set-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power' HiberbootEnabled 0 -Type DWord
  ${NIC}
  if ($nic) {
    $magic = Get-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword '*WakeOnMagicPacket' -ErrorAction SilentlyContinue
    if ($magic -and "$($magic.RegistryValue)" -ne '1') { Set-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword '*WakeOnMagicPacket' -RegistryValue 1 }
  }
  $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\cmd.exe" -Argument ${q(taskArguments({ exe, script, dataDir }))}
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -Priority 5
  $msg = 'Digite a senha desta conta, a mesma que voce usa para entrar no PC (se voce entra com PIN do Windows Hello, use a senha da conta). Ela fica guardada so no Windows, para o CLAUDIO funcionar antes de alguem entrar. O CLAUDIO nao ve nem guarda a senha.'
  for ($i = 1; $true; $i++) {
    $c = Get-Credential -UserName ${q(user)} -Message $msg
    if (-not $c) { throw 'cancelado' }
    try { Register-ScheduledTask -TaskName ${q(TASK)} -Action $action -Trigger $trigger -Settings $set -User ${q(user)} -Password $c.GetNetworkCredential().Password -RunLevel Limited -Description 'Mantem o CLAUDIO no ar para o celular antes do login.' -Force | Out-Null; break }
    catch { if ($i -ge 3) { throw }; $msg = 'O Windows nao aceitou essa senha. Use a senha da conta, nao o PIN.' }
  }
  $sid = (New-Object Security.Principal.NTAccount(${q(user)})).Translate([Security.Principal.SecurityIdentifier]).Value
  $svc = New-Object -ComObject Schedule.Service; $svc.Connect()
  $task = $svc.GetFolder('\\').GetTask(${q(TASK)})
  $task.SetSecurityDescriptor($task.GetSecurityDescriptor(4) + "(A;;GRGX;;;$sid)", 0)
  $r.ok = $true
} catch { $r.error = "$($_.Exception.Message)" }
[IO.File]::WriteAllText(${q(result)}, ($r | ConvertTo-Json -Compress))
`;
}

const removeScript = (result) => `
$r = @{ ok = $true; error = '' }
try { Unregister-ScheduledTask -TaskName ${q(TASK)} -Confirm:$false -ErrorAction Stop } catch { $r.ok = $false; $r.error = "$($_.Exception.Message)" }
[IO.File]::WriteAllText(${q(result)}, ($r | ConvertTo-Json -Compress))
`;

// Pede a permissão de administrador do Windows e espera o resultado.
async function elevated(makeScript) {
  const result = path.join(os.tmpdir(), `claudio-preparo-${crypto.randomUUID()}.json`);
  const args = `-NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encoded(makeScript(result))}`;
  try { await powershell(`Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList ${q(args)}`, 10 * 60 * 1000); }
  catch { throw new Error('O Windows não recebeu a permissão de administrador. Nada foi mudado.'); }
  let r = null;
  try { r = JSON.parse(fs.readFileSync(result, 'utf8').replace(/^\uFEFF/, '')); fs.unlinkSync(result); } catch { /* janela fechada antes do fim */ }
  if (!r || r.error === 'cancelado') throw new Error('Preparação cancelada antes do fim. Pode tentar de novo quando quiser.');
  if (!r.ok) throw new Error(`O Windows recusou: ${r.error}`);
  return true;
}

const prepare = ({ script, dataDir }) => elevated((result) => prepareScript({ exe: process.execPath, script, dataDir, user: `${os.hostname()}\\${os.userInfo().username}`, result }));
const unprepare = () => elevated(removeScript);

// Passa o turno para o CLAUDIO sem janela (ao sair do app). Sem a tarefa instalada, não faz nada.
function startTask() { spawn('schtasks.exe', ['/run', '/tn', TASK], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); }

// Desligar pedido pelo celular. O prazo deixa a resposta chegar e as tarefas pararem; com prazo o Windows fecha os
// programas sem perguntar, senão um "Salvar alterações?" deixaria o PC ligado com você longe.
const SHUTDOWN_DELAY = 15;
const shutdownArgs = () => ['/s', '/f', '/t', String(SHUTDOWN_DELAY), '/c', 'Desligando a pedido do CLAUDIO no celular.'];
function shutdown() {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'shutdown.exe');
  return new Promise((resolve, reject) => {
    execFile(exe, shutdownArgs(), { windowsHide: true, timeout: 10000 }, (err) => (err ? reject(new Error(err.code === 1190 ? 'O PC já está desligando.' : 'O Windows não deixou desligar.')) : resolve(SHUTDOWN_DELAY)));
  });
}

module.exports = { status, prepare, unprepare, startTask, shutdown, shutdownArgs, taskArguments, prepareScript, TASK };
