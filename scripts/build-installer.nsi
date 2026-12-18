; The installer and uninstaller are compiled in a single native NSIS pass.
; Keep all writes within this account, and leave personal data intact on uninstall.
!include "common.nsh"
!include "MUI2.nsh"
!include "extractAppPackage.nsh"
!include "nsProcess.nsh"

RequestExecutionLevel user
ManifestSupportedOS all
!define JARVIS_DIR "$LOCALAPPDATA\Programs\Jarvis Desktop"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
!define LINK "${PRODUCT_NAME}.lnk"
!define MUI_ABORTWARNING
!define MUI_PAGE_HEADER_TEXT "Install ${PRODUCT_NAME}"
!define MUI_PAGE_HEADER_SUBTEXT "Review the installation and permissions for this Windows account."
!define MUI_LICENSEPAGE_TEXT_TOP "Jarvis will be installed for this account only."
!define MUI_LICENSEPAGE_TEXT_BOTTOM "Click I Agree to install ${PRODUCT_NAME} or Cancel to exit."
!insertmacro licensePage
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro addLangs

!macro useJarvisDirectory
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "${JARVIS_DIR}"
!macroend

!macro checkJarvisClosed
  ; Ask the user to quit instead of terminating a process using only its name.
  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    retryCheck:
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
    ${nsProcess::Unload}
    ${If} $0 == 0
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Quit Jarvis from the notification area, then click Retry." /SD IDCANCEL IDRETRY retryCheck
      Abort
    ${EndIf}
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${AtLeastWin10}
  ${OrIfNot} ${RunningX64}
    MessageBox MB_ICONSTOP|MB_OK "Jarvis requires 64-bit Windows 10 or Windows 11."
    Abort
  ${EndIf}
  !insertmacro useJarvisDirectory
FunctionEnd

Function un.onInit
  !insertmacro useJarvisDirectory
FunctionEnd

Section "Install"
  !insertmacro checkJarvisClosed
  InitPluginsDir
  SetOutPath "$INSTDIR"
  !insertmacro extractEmbeddedAppPackage
  ${IfNot} ${FileExists} "$INSTDIR\resources\app.asar"
  ${OrIfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Abort "Jarvis could not be installed. Check available disk space and try again."
  ${EndIf}
  WriteUninstaller "$INSTDIR\${UNINSTALL_FILENAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${COMPANY_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\${UNINSTALL_FILENAME}"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "EstimatedSize" ${APP_64_UNPACKED_SIZE}
  CreateShortcut "$SMPROGRAMS\${LINK}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  WinShell::SetLnkAUMI "$SMPROGRAMS\${LINK}" "${APP_ID}"
  CreateShortcut "$DESKTOP\${LINK}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  WinShell::SetLnkAUMI "$DESKTOP\${LINK}" "${APP_ID}"
SectionEnd

Section "Uninstall"
  !insertmacro checkJarvisClosed
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "InstallLocation"
  ${If} $0 != "$INSTDIR"
    Abort "No Jarvis installation was found for this account."
  ${EndIf}
  SetOutPath "$TEMP"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  Delete "$SMPROGRAMS\${LINK}"
  Delete "$DESKTOP\${LINK}"
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  !include "${PROJECT_DIR}/dist/uninstall-files.nsh"
  RMDir "$INSTDIR"
SectionEnd
