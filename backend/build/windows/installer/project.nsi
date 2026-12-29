Unicode true

####
## Please note: Template replacements don't work in this file. They are provided with default defines like
## mentioned underneath.
## If the keyword is not defined, "wails_tools.nsh" will populate them with the values from ProjectInfo.
## If they are defined here, "wails_tools.nsh" will not touch them. This allows to use this project.nsi manually
## from outside of Wails for debugging and development of the installer.
##
## For development first make a wails nsis build to populate the "wails_tools.nsh":
## > wails build --target windows/amd64 --nsis
## Then you can call makensis on this file with specifying the path to your binary:
## For a AMD64 only installer:
## > makensis -DARG_WAILS_AMD64_BINARY=..\..\bin\app.exe
## For a ARM64 only installer:
## > makensis -DARG_WAILS_ARM64_BINARY=..\..\bin\app.exe
## For a installer with both architectures:
## > makensis -DARG_WAILS_AMD64_BINARY=..\..\bin\app-amd64.exe -DARG_WAILS_ARM64_BINARY=..\..\bin\app-arm64.exe
####
## The following information is taken from the ProjectInfo file, but they can be overwritten here.
####
## !define INFO_PROJECTNAME    "MyProject" # Default "{{.Name}}"
## !define INFO_COMPANYNAME    "MyCompany" # Default "{{.Info.CompanyName}}"
## !define INFO_PRODUCTNAME    "MyProduct" # Default "{{.Info.ProductName}}"
## !define INFO_PRODUCTVERSION "1.0.0"     # Default "{{.Info.ProductVersion}}"
## !define INFO_COPYRIGHT      "Copyright" # Default "{{.Info.Copyright}}"
###
## !define PRODUCT_EXECUTABLE  "Application.exe"      # Default "${INFO_PROJECTNAME}.exe"
## !define UNINST_KEY_NAME     "UninstKeyInRegistry"  # Default "${INFO_COMPANYNAME}${INFO_PRODUCTNAME}"
####
## !define REQUEST_EXECUTION_LEVEL "admin"            # Default "admin"  see also https://nsis.sourceforge.io/Docs/Chapter4.html
####
## Include the wails tools
####
## Installation par utilisateur : aucune élévation de droits (pas d'invite UAC),
## dossier %LOCALAPPDATA%\Programs\NoteCore. Les notes vivent ailleurs
## (%APPDATA%\NoteCore) et ne sont jamais touchées par l'installation, la mise à
## niveau ou la désinstallation.
!define REQUEST_EXECUTION_LEVEL "user"
!define WAILS_INSTALL_SCOPE "user"

!include "wails_tools.nsh"

# The version information for this two must consist of 4 parts
VIProductVersion "${INFO_PRODUCTVERSION}.0"
VIFileVersion    "${INFO_PRODUCTVERSION}.0"

VIAddVersionKey "CompanyName"     "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "${INFO_PRODUCTNAME} Installer"
VIAddVersionKey "ProductVersion"  "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion"     "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright"  "${INFO_COPYRIGHT}"
VIAddVersionKey "ProductName"     "${INFO_PRODUCTNAME}"

# Enable HiDPI support. https://nsis.sourceforge.io/Reference/ManifestDPIAware
ManifestDPIAware true

!include "MUI.nsh"

!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
# !define MUI_WELCOMEFINISHPAGE_BITMAP "resources\leftimage.bmp" #Include this to add a bitmap on the left side of the Welcome Page. Must be a size of 164x314
!define MUI_FINISHPAGE_NOAUTOCLOSE # Wait on the INSTFILES page so the user can take a look into the details of the installation steps
!define MUI_ABORTWARNING # This will warn the user if they exit from the installer.

!define MUI_WELCOMEPAGE_TITLE "$(WelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(WelcomeText)"
!define MUI_FINISHPAGE_TITLE "$(FinishTitle)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PRODUCT_EXECUTABLE}"
!define MUI_FINISHPAGE_RUN_TEXT "$(FinishRun)"
!define MUI_FINISHPAGE_TEXT "$(FinishText)"

!insertmacro MUI_PAGE_WELCOME # Welcome to the installer page.
# !insertmacro MUI_PAGE_LICENSE "resources\eula.txt" # Adds a EULA page to the installer
!insertmacro MUI_PAGE_DIRECTORY # In which folder install page.
!insertmacro MUI_PAGE_INSTFILES # Installing page.
!insertmacro MUI_PAGE_FINISH # Finished installation page.

!insertmacro MUI_UNPAGE_INSTFILES # Uinstalling page

!insertmacro MUI_LANGUAGE "English" # First: used when Windows is in neither language
!insertmacro MUI_LANGUAGE "French"

LangString WelcomeTitle ${LANG_ENGLISH} "Welcome to NoteCore"
LangString WelcomeTitle ${LANG_FRENCH} "Bienvenue dans NoteCore"
LangString WelcomeText ${LANG_ENGLISH} "NoteCore is a Markdown note-taking application that works offline, on your computer.$\r$\n$\r$\nYour notes stay on this computer: installing, updating and uninstalling never delete them.$\r$\n$\r$\nClick Next to continue."
LangString WelcomeText ${LANG_FRENCH} "NoteCore est une application de prise de notes Markdown, locale et hors ligne.$\r$\n$\r$\nVos notes restent sur cet ordinateur : l'installation, la mise à jour et la désinstallation ne les suppriment jamais.$\r$\n$\r$\nCliquez sur Suivant pour continuer."
LangString FinishTitle ${LANG_ENGLISH} "NoteCore is installed"
LangString FinishTitle ${LANG_FRENCH} "NoteCore est installé"
LangString FinishRun ${LANG_ENGLISH} "Start NoteCore"
LangString FinishRun ${LANG_FRENCH} "Lancer NoteCore"
LangString FinishText ${LANG_ENGLISH} "The first time it starts, a short guide shows you the essentials. You can open it again at any time from the Settings."
LangString FinishText ${LANG_FRENCH} "Au premier lancement, un guide de prise en main vous présente l'essentiel. Vous pouvez le rouvrir à tout moment depuis les Paramètres."

## The following two statements can be used to sign the installer and the uninstaller. The path to the binaries are provided in %1
#!uninstfinalize 'signtool --file "%1"'
#!finalize 'signtool --file "%1"'

Name "${INFO_PRODUCTNAME}"
OutFile "..\..\bin\${INFO_PROJECTNAME}-${ARCH}-installer.exe" # Name of the installer's file.
!ifdef WAILS_INSTALL_SCOPE
  !if "${WAILS_INSTALL_SCOPE}" == "user"
    InstallDir "$LOCALAPPDATA\Programs\${INFO_PRODUCTNAME}"
  !else
    InstallDir "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
  !endif
!else
  InstallDir "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
!endif # Default installing folder ($PROGRAMFILES is Program Files folder).
# Mise à jour : reprendre le dossier choisi la première fois, sinon une seconde
# copie s'installerait dans le dossier par défaut. NSIS retire le « .exe » final.
InstallDirRegKey HKCU "${UNINST_KEY}" "DisplayIcon"
ShowInstDetails show # This will always show the installation details.

Function .onInit
   !insertmacro wails.checkArchitecture
FunctionEnd

# Mise à jour depuis l'application : l'installateur tourne en silence (/S), sans
# la page finale qui propose de lancer NoteCore. Il le relance donc lui-même.
Function .onInstSuccess
    ${If} ${Silent}
        Exec '"$INSTDIR\${PRODUCT_EXECUTABLE}"'
    ${EndIf}
FunctionEnd

# Until 0.7.2, the app starts this installer first and closes afterwards. A
# silent installer skips a file in use without a word, then starts the old
# version again: wait until the file is free. With the assistant, NSIS shows
# its own "try again" message instead.
Function waitForClose
    ${IfNot} ${Silent}
        Return
    ${EndIf}
    StrCpy $1 0
    ${While} ${FileExists} "$INSTDIR\${PRODUCT_EXECUTABLE}"
        ClearErrors
        FileOpen $0 "$INSTDIR\${PRODUCT_EXECUTABLE}" a
        ${IfNot} ${Errors}
            FileClose $0
            Return
        ${EndIf}
        IntOp $1 $1 + 1
        ${If} $1 > 120 # one minute
            SetErrorLevel 2
            Abort
        ${EndIf}
        Sleep 500
    ${EndWhile}
FunctionEnd

Section
    !insertmacro wails.setShellContext

    !insertmacro wails.webview2runtime

    SetOutPath $INSTDIR
    Call waitForClose

    !insertmacro wails.files

    CreateShortcut "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"
    CreateShortCut "$DESKTOP\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"

    !insertmacro wails.associateFiles
    !insertmacro wails.associateCustomProtocols

    !insertmacro wails.writeUninstaller
SectionEnd

Section "uninstall"
    !insertmacro wails.setShellContext

    # Données du moteur d'affichage (WebView2), régénérables. Les notes sont dans
    # $AppData\NoteCore : ce dossier n'est PAS supprimé.
    RMDir /r "$AppData\${PRODUCT_EXECUTABLE}"

    # Seulement ce que l'installateur a posé, jamais « /r » : le dossier est
    # choisi par l'utilisateur et peut contenir ses fichiers, notes comprises.
    Delete "$INSTDIR\${PRODUCT_EXECUTABLE}"

    Delete "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk"
    Delete "$DESKTOP\${INFO_PRODUCTNAME}.lnk"

    !insertmacro wails.unassociateFiles
    !insertmacro wails.unassociateCustomProtocols

    !insertmacro wails.deleteUninstaller

    # Sans effet si le dossier contient encore quelque chose.
    RMDir $INSTDIR
SectionEnd
