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
    $HealthCheck = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'health-check.sh') -Raw
    $RemoteScript = @'
set -eu
export LC_ALL=C
unit=mieszko-weekly-wastage-web.service
systemctl show "$unit" -p LoadState -p ActiveState -p SubState -p MainPID
'@
    $RemoteScript += "`n" + $HealthCheck
}

# SSH must read the script as LF-terminated text. Keep host verification enabled.
$RemoteScript = $RemoteScript.Replace("`r`n", "`n").TrimEnd("`r", "`n") + "`n"
$RemoteScript | & $Ssh.Source -T -o BatchMode=yes -o StrictHostKeyChecking=yes -- $Target 'tr -d "\015" | bash -s'
if ($LASTEXITCODE -ne 0) {
    throw "Remote $Mode failed with SSH exit code $LASTEXITCODE."
}
