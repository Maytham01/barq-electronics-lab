<#
  launch.ps1 - start the BARQ night shift: screenshot/static service, checkpoints, and the 12 agents.
  Every process is created through WMI (start-detached.ps1) so it survives a restart of the Claude session.
  .\launch.ps1 [-Only A01,A07] [-NoAgents] [-NoServices]
#>
param([string[]]$Only, [switch]$NoAgents, [switch]$NoServices)
$ErrorActionPreference = 'Stop'
. 'C:\Maytham\00-system\tools\agy-pool\start-detached.ps1'
$root = 'C:\Maytham\20-projects\28-misc\barq'
$wroot = '/mnt/c/Maytham/20-projects/28-misc/barq'
$deadline = '2026-11-25T06:30:00+03:00'

if (-not $NoServices) {
  $svcPid = Start-Detached "`"C:\Program Files\nodejs\node.exe`" `"$root\.orchestra\svc\shot-service.mjs`""
  "shot-service -> pid $svcPid"
  $ckPid = Start-Detached "wsl.exe -d Ubuntu -- bash $wroot/.orchestra/checkpoint.sh"
  "checkpoints -> pid $ckPid"
}
if ($NoAgents) { return }

# agent id, account, primary model, fallback model (same account; no account rotation)
$X = 'gemini-4-hydrogen-xhigh'; $H = 'gemini-4-hydrogen-high'; $M = 'gemini-4-hydrogen-medium'
$agents = @(
  @('A01-shell',       1,  $H, $M),
  @('A02-analog',      2,  $X, $H),
  @('A03-devices',     3,  $X, $H),
  @('A04-digital',     4,  $H, $M),
  @('A05-model',       5,  $H, $M),
  @('A06-editor',      6,  $X, $H),
  @('A07-flow',        7,  $X, $H),
  @('A08-instruments', 8,  $X, $H),
  @('A09-labs',        9,  $H, $M),
  @('A10-verify',      10, $H, $M),
  @('A11-identity',    11, $X, $H),
  @('A12-runtime',     12, $X, $H)
)
foreach ($a in $agents) {
  $name = $a[0]; $id = $name.Substring(0, 3)
  if ($Only -and ($Only -notcontains $id)) { continue }
  $cmd = "wsl.exe -d Ubuntu -- bash /mnt/c/Maytham/00-system/tools/agy-pool/run-until.sh $($a[1]) $($a[2]) $($a[3]) $wroot $wroot/.orchestra/prompts/$name.md $wroot/.orchestra/runs $deadline"
  $agentPid = Start-Detached $cmd
  '{0} acc{1} {2} (fallback {3}) -> pid {4}' -f $name, $a[1], $a[2], $a[3], $agentPid
  Start-Sleep -Milliseconds 1500
}
