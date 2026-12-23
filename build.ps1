# Compila o Bird Isle Launcher com o compilador C# que já vem no Windows (.NET Framework 4.x).
# A interface (ui/) é empacotada com esbuild e embutida no exe junto com as DLLs do WebView2 (lib/),
# então o launcher continua sendo um arquivo só.
# Uso: ./build.ps1 [-Versao 1.2.3] [-Saida dist] [-SemUi]
param([string]$Versao = "", [string]$Saida = "dist", [switch]$SemUi)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { throw "csc.exe não encontrado em $csc" }
New-Item -ItemType Directory -Force $Saida | Out-Null
$Saida = (Resolve-Path $Saida).Path

# 1) interface: bundle e zip de ui/public
if (-not $SemUi) {
  Push-Location ui
  if (-not (Test-Path node_modules)) { npm ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw "npm ci falhou" } }
  npm run build; if ($LASTEXITCODE -ne 0) { throw "Falha no bundle da interface" }
  Pop-Location
}
$zip = Join-Path $Saida "ui.zip"
if (Test-Path $zip) { Remove-Item $zip }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path "ui\public").Path, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

# 2) exe
$fontes = @("src\Launcher.cs", "src\JanelaWeb.cs")
if ($Versao) {
  if ($Versao -notmatch '^\d+\.\d+\.\d+$') { throw "Versão inválida: $Versao" }
  $tmp = Join-Path $Saida "Launcher.versao.cs"
  (Get-Content "src\Launcher.cs" -Raw -Encoding UTF8) -replace 'Atual = "\d+\.\d+\.\d+"', "Atual = `"$Versao`"" | Set-Content $tmp -Encoding UTF8
  $fontes[0] = $tmp
}
$refs = "/r:System.Web.Extensions.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:System.Core.dll",
        "/r:System.IO.Compression.dll", "/r:lib\Microsoft.Web.WebView2.Core.dll", "/r:lib\Microsoft.Web.WebView2.WinForms.dll"
$recursos = "/resource:src\PixelifySans.ttf,PixelifySans.ttf", "/resource:$zip,ui.zip",
            "/resource:lib\Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.Core.dll",
            "/resource:lib\Microsoft.Web.WebView2.WinForms.dll,Microsoft.Web.WebView2.WinForms.dll",
            "/resource:lib\WebView2Loader.dll,WebView2Loader.dll"
& $csc /nologo /optimize+ /platform:x64 /target:winexe "/out:$Saida\Bird Isle Launcher.exe" /win32icon:src\icon.ico @refs @recursos @fontes
if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar" }
if ($Versao) { Remove-Item $fontes[0] }
Remove-Item $zip
Write-Host "Pronto: $Saida\Bird Isle Launcher.exe"
