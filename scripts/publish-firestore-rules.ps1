$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$cli = @('--config.store-dir=.pnpm-store', 'dlx', 'firebase-tools')
Write-Host 'Authorize the Google account that owns the hisabkitab-5a9f4 Firebase project.'
& pnpm @cli login
if ($LASTEXITCODE -ne 0) { throw 'Firebase login could not start.' }
$accounts = (& pnpm @cli login:list --json | Out-String | ConvertFrom-Json)
if (-not $accounts.result -and -not $accounts.user) {
  Write-Host 'If the browser supplied an authorization code, paste it here.'
  $secureCode = Read-Host 'Authorization code' -AsSecureString
  $code = [System.Net.NetworkCredential]::new('', $secureCode).Password
  if (-not $code) { throw 'Authorization code required.' }
  & pnpm @cli login $code
  $code = $null
  if ($LASTEXITCODE -ne 0) { throw 'Firebase authorization failed.' }
}
Write-Host 'Publishing UID-restricted Firestore rules to hisabkitab-5a9f4.'
& pnpm @cli deploy --only firestore:rules --project hisabkitab-5a9f4
if ($LASTEXITCODE -ne 0) { throw 'Rules deployment failed. Check project permissions.' }
Write-Host 'Rules published. Return to Hisab Kit and press Retry.'
