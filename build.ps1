# Compila o Bird Isle Launcher com o compilador C# que já vem no Windows (.NET Framework 4.x).
# Uso: ./build.ps1 [-Versao 1.2.3] [-Saida dist]
param([string]$Versao = "", [string]$Saida = "dist")
$ErrorActionPreference = "Stop"
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { throw "csc.exe não encontrado em $csc" }
New-Item -ItemType Directory -Force $Saida | Out-Null
$fonte = "src\Launcher.cs"
if ($Versao) {
  if ($Versao -notmatch '^\d+\.\d+\.\d+$') { throw "Versão inválida: $Versao" }
  $tmp = Join-Path $Saida "Launcher.versao.cs"
  (Get-Content $fonte -Raw -Encoding UTF8) -replace 'Atual = "\d+\.\d+\.\d+"', "Atual = `"$Versao`"" | Set-Content $tmp -Encoding UTF8
  $fonte = $tmp
}
$refs = "/r:System.Web.Extensions.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:System.Core.dll"
& $csc /nologo /optimize+ /target:winexe "/out:$Saida\Bird Isle Launcher.exe" /win32icon:src\icon.ico @refs $fonte
if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar" }
if ($Versao) { Remove-Item $fonte }
Write-Host "Pronto: $Saida\Bird Isle Launcher.exe"
