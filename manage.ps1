param([ValidateSet('Install','Uninstall','Enable','Disable','Gallery','Backup','Restore')][string]$Action='Install',[string]$Magpie,[string]$Archive)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$data=if($env:MAGPIE_CAM_HOME){$env:MAGPIE_CAM_HOME}else{Join-Path $HOME '.magpie-cam'}
if($Action -in 'Gallery','Backup','Restore'){
 $bun=Get-ChildItem -LiteralPath (Join-Path $HOME '.cache/magpie/bun') -Filter 'magpie-bun.exe' -File -Recurse -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
 if(!$bun){$bun=(Get-Command bun).Source}
 if($Action -eq 'Gallery'){ & $bun (Join-Path $root 'manager/server.ts');exit $LASTEXITCODE }
 & $bun (Join-Path $root 'manager/archive.ts') $Action $Archive;exit $LASTEXITCODE
}
if(!$Magpie){$Magpie=Get-Process -Name 'magpie-windows-amd64','magpie' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Path}
if(!$Magpie){$Magpie=(Get-Command magpie).Source}
function Invoke-CamMagpie {
 # Piping stdout makes PowerShell wait for the Windows GUI executable's CLI mode.
 & $Magpie @args | Out-String -Stream
 if($LASTEXITCODE -ne 0){throw "Magpie failed ($LASTEXITCODE)"}
}
$component=Join-Path $root 'cam'
function Assert-CamLibrary {
 $registered=Invoke-CamMagpie library | Out-String
 if($registered -notmatch '(?m)^\s*cam\s+https?://[^\s]+/mcp/magpie/tools/cam(?:\s|$)'){throw 'CAM server not found or name occupied. Check Library > MCP. No other server was changed.'}
}
switch($Action){
 Install {
  $version=(Get-Item -LiteralPath $Magpie).VersionInfo.ProductVersion
  if(!$version){$version=(& $Magpie version | Out-String)}
  if($version -notmatch '(\d+\.\d+\.\d+)' -or [version]$Matches[1] -lt [version]'0.1.6343'){throw 'CAM needs Magpie 0.1.6343 or newer.'}
  Invoke-CamMagpie plugin add $component
  Assert-CamLibrary
  Invoke-CamMagpie library mcp agents cam codex
  Write-Host 'Restart Codex. Keep this installation directory in place.'
 }
 Disable {Invoke-CamMagpie plugin off $component}
 Enable {Invoke-CamMagpie plugin on $component}
 Uninstall {
  $registered=Invoke-CamMagpie library | Out-String
  if($registered -match '(?m)^\s*cam\s+https?://[^\s]+/mcp/magpie/tools/cam(?:\s|$)'){Invoke-CamMagpie library mcp agents cam none}
  Invoke-CamMagpie plugin rm $component
  Invoke-CamMagpie library | Out-Null
  Write-Host "Local index and selections retained in $data"
 }
}

