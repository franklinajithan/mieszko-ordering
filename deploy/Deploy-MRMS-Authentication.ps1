[CmdletBinding()]
param(
    [string] $SshTarget = 'backend@192.168.128.139',
    [Parameter(Mandatory)] [ValidatePattern('^[a-f0-9]{40}$')] [string] $Commit,
    [string] $NginxSite = '/etc/nginx/conf.d/mrms-v2-8444.conf'
)
$ErrorActionPreference = 'Stop'
if ($SshTarget -notmatch '^[a-zA-Z0-9_][a-zA-Z0-9_-]*@[a-zA-Z0-9.-]+$' -or
    ($NginxSite -ne '/etc/nginx/conf.d/mrms-v2-8444.conf' -and
        $NginxSite -notmatch '^/etc/nginx/sites-enabled/[a-zA-Z0-9._-]+$')) {
    throw 'Enter an SSH user@host and the enabled MRMS-only Nginx site path.'
}
$Payload = Join-Path $PSScriptRoot 'deploy-mrms-authentication.sh'
if (-not (Test-Path -LiteralPath $Payload)) { throw 'Run this script from the verified MRMS release checkout.' }
$Remote = (& ssh $SshTarget 'mktemp -d /tmp/mrms-auth.XXXXXXXXXX' | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0 -or $Remote -notmatch '^/tmp/mrms-auth\.[a-zA-Z0-9]+$') {
    throw 'Could not prepare a private release upload directory over SSH.'
}
try {
    & scp $Payload "${SshTarget}:${Remote}/deploy.sh"
    if ($LASTEXITCODE -ne 0) { throw 'Could not upload the release script.' }
    & ssh -tt $SshTarget "bash '$Remote/deploy.sh' '$Commit' '$NginxSite'"
    if ($LASTEXITCODE -ne 0) { throw "MRMS deployment stopped (SSH exit $LASTEXITCODE). The deployment stage and error are printed above." }
} finally {
    & ssh $SshTarget "rm -rf -- '$Remote'" | Out-Null
}
