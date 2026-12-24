# Bird Isle Launcher

Aplicativo independente (C#, .NET Framework 4, já incluso no Windows 10 e 11) que instala, atualiza e repara o Bird Isle.

## Para jogadores
1. Baixe `BirdIsleLauncher.exe` da [release mais nova](https://github.com/falcon-gg/bird-isle-launcher/releases/latest).
2. Coloque numa pasta sua (ex.: `D:\Jogos\BirdIsle`) e abra. O jogo é instalado em `Jogo\` ao lado do launcher.
3. Entre na sua conta ou crie uma. O jogo abre já conectado; sem conta, o botão **JOGAR** não abre o jogo.
4. Clique em **JOGAR**. Em cada abertura o launcher confere se há versão nova.

Seus dados ficam na sua conta e em `%APPDATA%\Bird Isle`; o launcher nunca mexe neles. A sessão da conta passa do launcher para o jogo por `%LOCALAPPDATA%\Bird Isle Launcher\sessao.json`, apagado quando o launcher a recebe de volta.

## Como funciona
- Lê `update.json` da release mais nova de [bird-isle-releases](https://github.com/falcon-gg/bird-isle-releases) (link público `releases/latest/download`, sem API e sem token).
- Compara o SHA-256 de cada arquivo instalado com o manifesto e baixa **só o que é novo ou mudou** (arquivos `.gz` nomeados pelo hash).
- Confere o SHA-256 de cada download antes de trocar o arquivo; se não bater, tenta de novo e não estraga a instalação.
- Apaga arquivos que saíram do jogo (somente os que ele mesmo instalou).
- **Reparar arquivos** recalcula o hash de tudo e baixa de novo o que estiver corrompido ou faltando.
- **Auto-atualização**: lê `launcher.json` da release mais nova deste repositório, baixa o exe novo, confere o hash, troca e reinicia.
- Nenhum token do GitHub está no executável.

## Linha de comando
| Opção | Uso |
| --- | --- |
| `--pasta=X` | instala o jogo em outra pasta |
| `--jogar` | abre o jogo assim que estiver atualizado |
| `--sincronizar [--reparar]` | atualiza sem janela (testes e scripts) |
| `--sem-auto-atualizar` | pula a atualização do launcher |
| `--versao` | mostra a versão |

## Publicar uma versão nova do launcher
```powershell
git tag launcher-v1.0.1
git push origin launcher-v1.0.1
```
O GitHub Actions compila, gera `launcher.json` com o SHA-256 e publica. Todo launcher instalado se atualiza na próxima abertura.

## Compilar localmente
```powershell
./build.ps1 -Versao 1.0.0
```
