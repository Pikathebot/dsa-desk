; Updating or uninstalling deletes the whole install folder. Stop if that folder holds anything that isn't ours.
!macro refuseSharedFolder DIR
  StrCpy $R9 ""
  ${If} "${DIR}" != ""
    FindFirst $R7 $R8 "${DIR}\*.*"
    ${DoWhile} $R8 != ""
      ${If} $R8 != "."
      ${AndIf} $R8 != ".."
      ${AndIf} $R8 != "locales"
      ${AndIf} $R8 != "resources"
      ${AndIf} ${FileExists} "${DIR}\$R8\*.*"
        StrCpy $R9 $R8
      ${EndIf}
      FindNext $R7 $R8
    ${Loop}
    FindClose $R7
  ${EndIf}
  ${If} $R9 != ""
    MessageBox MB_OK|MB_ICONSTOP "DSA Desk is installed in ${DIR}, which also contains the folder $\"$R9$\". Continuing would delete it, so setup will close. Nothing was changed." /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}
!macroend

!macro refuseRegistered ROOT VIEW
  SetRegView ${VIEW}
  ReadRegStr $R6 ${ROOT} "${INSTALL_REGISTRY_KEY}" InstallLocation
  !insertmacro refuseSharedFolder "$R6"
!macroend

!macro customInit
  ; Installed for this user or for everyone, in either registry view.
  !insertmacro refuseRegistered HKCU 64
  !insertmacro refuseRegistered HKLM 64
  !insertmacro refuseRegistered HKCU 32
  !insertmacro refuseRegistered HKLM 32
  ${If} ${RunningX64}
    SetRegView 64
  ${EndIf}
!macroend

!macro customUnInit
  !insertmacro refuseSharedFolder "$INSTDIR"
!macroend

; Chromium's sandbox must be able to read the app folder. Some PCs lack this default Windows permission under
; AppData, and the app then crashes at startup. Read-only, this folder only, same as Program Files.
!macro customInstall
  nsExec::ExecToLog '"$SYSDIR\icacls.exe" "$INSTDIR" /grant *S-1-15-2-1:(OI)(CI)(RX)'
  Pop $0
!macroend
