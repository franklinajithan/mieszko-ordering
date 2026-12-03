# Requires Windows PowerShell 5.1+ or PowerShell 7 and OpenSSH.
[CmdletBinding()]
param(
    [ValidateSet('Inspect', 'Status')]
    [string]$Mode = 'Inspect',

    [Parameter(Mandatory)]
    [ValidatePattern('^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?[A-Za-z0-9][A-Za-z0-9.-]*$')]
    [string]$Target
)

$ErrorActionPreference = 'Stop'
$Ssh = Get-Command ssh -CommandType Application -ErrorAction Stop

if ($Mode -eq 'Inspect') {
    $RemoteScript = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'inspect.sh') -Raw
} else {
    $RemoteScript = @'
set -eu
export LC_ALL=C
unit=mieszko-weekly-wastage-web.service
systemctl show "$unit" -p LoadState -p ActiveState -p SubState -p MainPID
if command -v curl >/dev/null; then
  if curl --fail --silent --output /dev/null --max-time 5 http://127.0.0.1:3100/setup; then
    printf 'Loopback web readiness: HTTP request succeeded\n'
  else
    printf 'Loopback web readiness: HTTP request failed\n'
    exit 1
  fi
fi
'@
}

# SSH must read the script as LF-terminated text. Keep host verification enabled.
$RemoteScript = $RemoteScript.Replace("`r`n", "`n").TrimEnd("`r", "`n") + "`n"
$RemoteScript | & $Ssh.Source -T -o BatchMode=yes -o StrictHostKeyChecking=yes -- $Target 'tr -d "\015" | bash -s'
if ($LASTEXITCODE -ne 0) {
    throw "Remote $Mode failed with SSH exit code $LASTEXITCODE."
}
