[CmdletBinding()]
param(
    [Parameter(Mandatory, Position=0)]
    [ValidateSet('install','remove')]
    [string]$Action,
    [Parameter(Position=1)]
    [string]$Directory
)
$ErrorActionPreference = 'Stop'
$name = 'AlarMap Auto Update'
$marker = 'Managed by AlarMap updater/schedule/windows.ps1'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$user = $identity.Name
$existing = Get-ScheduledTask -TaskPath '\' | Where-Object { $_.TaskName -eq $name }
if ($existing) {
    if ($existing.Description -ne $marker) { throw 'Existing task belongs to another installation.' }
    # Task Scheduler can return a local account name, DOMAIN\user or a SID.
    $owner = $existing.Principal.UserId
    if ($owner -ne $identity.User.Value) {
        $account = [Security.Principal.NTAccount]::new($owner)
        $owner = $account.Translate([Security.Principal.SecurityIdentifier]).Value
    }
    if ($owner -ne $identity.User.Value) { throw 'Existing task belongs to another user.' }
}
if ($Action -eq 'remove') {
    if ($existing) { Unregister-ScheduledTask -TaskPath '\' -TaskName $name -Confirm:$false }
    return
}
if (!$Directory -or !(Test-Path -LiteralPath $Directory -PathType Container)) {
    throw 'Expected an existing installation directory.'
}
$install = (Get-Item -LiteralPath $Directory).FullName
$manager = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..\manage.mjs')).FullName
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
& $node $manager check $install
if ($LASTEXITCODE -ne 0) { throw 'Invalid AlarMap installation. Scheduled task unchanged.' }
$arguments = '"{0}" auto "{1}"' -f $manager, ($install -replace '(\\+)$', '$1$1')
$run = New-ScheduledTaskAction -Execute $node -Argument $arguments
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddHours(6) -RepetitionInterval (New-TimeSpan -Hours 6)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskPath '\' -TaskName $name -Description $marker -Action $run -Trigger $trigger -Settings $settings -Principal $principal -Force
