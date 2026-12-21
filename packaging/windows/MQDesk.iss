[Setup]
AppId=andyxqq.MQDesk
AppName=MQDesk
AppVersion={#AppVersion}
AppPublisher=andyxqq
AppPublisherURL=https://github.com/andyxqq/MQDesk
VersionInfoVersion={#AppVersion}.0
PrivilegesRequired=lowest
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DefaultDirName={localappdata}\Programs\MQDesk
DisableDirPage=no
UsePreviousAppDir=yes
AppMutex=Local\MQDesk.Desktop
UninstallDisplayIcon={app}\MQDesk.exe
SetupIconFile=MQDesk.ico
OutputDir=..\..\build\release
OutputBaseFilename=MQDesk-{#AppVersion}-Setup-x64
WizardStyle=modern
ShowLanguageDialog=yes
Compression=lzma2
SolidCompression=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "..\..\build\MQDesk.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\THIRD_PARTY_NOTICES.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\MQDesk"; Filename: "{app}\MQDesk.exe"
Name: "{userdesktop}\MQDesk"; Filename: "{app}\MQDesk.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\MQDesk.exe"; Description: "{cm:LaunchProgram,MQDesk}"; Flags: nowait postinstall skipifsilent

[CustomMessages]
english.Runtime=Install Microsoft Edge WebView2 Runtime and run Setup again. Open Microsoft's download page now?
chinesesimplified.Runtime=请安装 Microsoft Edge WebView2 运行时后重新运行安装程序。现在打开微软下载页面？
english.RemoveData=Also delete the default MQDesk database for this user? This affects standalone copies too.
chinesesimplified.RemoveData=是否同时删除当前用户的默认 MQDesk 数据库？免安装版也会受影响。
english.ConfirmData=Permanently delete connections, saved passwords, messages and preferences? This cannot be undone.
chinesesimplified.ConfirmData=确定永久删除连接、已保存的密码、消息历史及偏好设置？此操作无法撤销。
english.DeleteFailed=Some database files could not be removed. Check %1.
chinesesimplified.DeleteFailed=部分数据库文件未能删除，请检查 %1。

[Code]
function HasRuntime(Root: HKEY): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0');
end;

function InitializeSetup(): Boolean;
var
  ErrorCode: Integer;
begin
  Result := HasRuntime(HKLM32) or HasRuntime(HKCU32);
  if not Result then begin
    Log('WebView2 Runtime missing');
    if not WizardSilent then
      if MsgBox(CustomMessage('Runtime'), mbConfirmation, MB_YESNO) = IDYES then
        ShellExec('open', 'https://developer.microsoft.com/microsoft-edge/webview2/', '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DB: String;
begin
  if (CurUninstallStep <> usPostUninstall) or UninstallSilent then Exit;
  DB := ExpandConstant('{localappdata}\MQDesk\mqdesk.sqlite3');
  if not FileExists(DB) then Exit;
  if MsgBox(CustomMessage('RemoveData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) <> IDYES then Exit;
  if MsgBox(CustomMessage('ConfirmData'), mbError, MB_YESNO or MB_DEFBUTTON2) <> IDYES then Exit;
  if DeleteFile(DB) then begin
    DeleteFile(DB + '-wal');
    DeleteFile(DB + '-shm');
    DeleteFile(DB + '-journal');
    DeleteFile(DB + '.pre-update');
  end;
  if FileExists(DB) or FileExists(DB + '-wal') or FileExists(DB + '-shm') or FileExists(DB + '-journal') then
    MsgBox(FmtMessage(CustomMessage('DeleteFailed'), [ExtractFileDir(DB)]), mbError, MB_OK);
end;
