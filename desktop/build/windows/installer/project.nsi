Unicode true

!include "wails_tools.nsh"

!define HELPER_SERVICE "LatteVPNHelper"
!define HELPER_DIR_NAME "LatteVPN"
!define SERVICE_NOT_FOUND 1060

VIProductVersion "${INFO_PRODUCTVERSION}.0"
VIFileVersion    "${INFO_PRODUCTVERSION}.0"

VIAddVersionKey "CompanyName"     "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "${INFO_PRODUCTNAME} Installer"
VIAddVersionKey "ProductVersion"  "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion"     "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright"  "${INFO_COPYRIGHT}"
VIAddVersionKey "ProductName"     "${INFO_PRODUCTNAME}"

ManifestDPIAware true

!include "MUI.nsh"

!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Name "${INFO_PRODUCTNAME}"
OutFile "..\..\bin\${INFO_PROJECTNAME}-windows-${ARCH}-setup.exe"
InstallDir "$PROGRAMFILES64\${INFO_PRODUCTNAME}"
ShowInstDetails show

Function .onInit
   !insertmacro wails.checkArchitecture
FunctionEnd

Section
    !insertmacro wails.setShellContext

    !insertmacro wails.webview2runtime

    SetOutPath $INSTDIR

    nsExec::Exec 'net stop ${HELPER_SERVICE}'
    Pop $0

    File "/oname=${PRODUCT_EXECUTABLE}.new" "${ARG_WAILS_AMD64_BINARY}"
    File "tmp\wintun.dll"

    StrCpy $1 0
    swapExecutable:
    ClearErrors
    Delete "$INSTDIR\${PRODUCT_EXECUTABLE}"
    IfFileExists "$INSTDIR\${PRODUCT_EXECUTABLE}" 0 executableFree
    IntOp $1 $1 + 1
    IntCmp $1 20 swapFailed
    Sleep 500
    Goto swapExecutable
    executableFree:
    ClearErrors
    Rename "$INSTDIR\${PRODUCT_EXECUTABLE}.new" "$INSTDIR\${PRODUCT_EXECUTABLE}"
    IfErrors swapFailed swapDone
    swapFailed:
    Delete "$INSTDIR\${PRODUCT_EXECUTABLE}.new"
    SetErrorLevel 5
    Abort "Could not replace the running application"
    swapDone:

    CreateShortcut "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"

    !insertmacro wails.writeUninstaller

    ExecWait '"$INSTDIR\${PRODUCT_EXECUTABLE}" --install-helper' $2
    IntCmp $2 0 helperReady
    DetailPrint "Could not set up the Latte VPN service. The app can retry it later."
    helperReady:
    RMDir /r "$PROGRAMFILES64\${HELPER_DIR_NAME}"

    IfSilent 0 notSilent
    Exec '"$WINDIR\explorer.exe" "$INSTDIR\${PRODUCT_EXECUTABLE}"'
    notSilent:
SectionEnd

Section "uninstall"
    !insertmacro wails.setShellContext

    nsExec::Exec 'sc stop ${HELPER_SERVICE}'
    Pop $0
    nsExec::Exec 'sc delete ${HELPER_SERVICE}'
    Pop $0

    StrCpy $1 0
    waitForService:
    nsExec::Exec 'sc query ${HELPER_SERVICE}'
    Pop $0
    IntCmp $0 ${SERVICE_NOT_FOUND} serviceGone
    IntOp $1 $1 + 1
    IntCmp $1 50 serviceStillRunning
    Sleep 200
    Goto waitForService

    serviceGone:
    RMDir /r "$APPDATA\${HELPER_DIR_NAME}"
    RMDir /r "$PROGRAMFILES64\${HELPER_DIR_NAME}"
    serviceStillRunning:

    Delete "$INSTDIR\${PRODUCT_EXECUTABLE}"
    Delete "$INSTDIR\wintun.dll"
    Delete "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Latte VPN"

    !insertmacro wails.deleteUninstaller

    RMDir $INSTDIR
SectionEnd
