; Hcanvas desktop-bundled CLI provisioning for Windows NSIS installs and updates.
; Invokes the installed app in maintenance mode so the same JS provisioning code
; owns CLI wrappers, user PATH and the global Hcanvas Agent Skill.
!include "LogicLib.nsh"

!macro customInstall
  DetailPrint "Provisioning hcanvas CLI and Hcanvas Agent Skill..."
  nsExec::ExecToLog '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --provision-cli'
  Pop $0
  ${If} $0 != 0
    DetailPrint "hcanvas CLI provisioning returned $0; Hcanvas will retry on startup."
  ${EndIf}
!macroend

!macro customUnInstall
  DetailPrint "Removing the desktop-provided hcanvas CLI path entry..."
  nsExec::ExecToLog '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --unprovision-cli'
  Pop $0
  ${If} $0 != 0
    DetailPrint "hcanvas CLI cleanup returned $0."
  ${EndIf}
!macroend
