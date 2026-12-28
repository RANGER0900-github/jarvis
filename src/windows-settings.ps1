# Windows PowerShell 5.1. Only this bundled script is executable. All parameters arrive as JSON.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$WarningPreference='SilentlyContinue'
$utf=New-Object Text.UTF8Encoding($false)
$reader=[IO.StreamReader]::new([Console]::OpenStandardInput(),$utf)
$writer=[IO.StreamWriter]::new([Console]::OpenStandardOutput(),$utf)
$writer.AutoFlush=$true
$q=ConvertFrom-Json -InputObject ($reader.ReadToEnd())
$failure='This Windows feature is unavailable or managed by policy. Check Settings.'
function Fail($s){$script:failure=$s;throw $s}
function Ok($s,$e='Windows readback'){return @{text=$s;verified=$true;evidence=$e}}
function Guide($page,$s){
 Start-Process -FilePath ('ms-settings:'+$page)
 return @{text=$s;verified=$false;uncertain=$true;status='needs_user'}
}
function Open-Page($page){
 if($page -notmatch '^[a-z0-9-]+$'){Fail 'Invalid settings destination.'}
 Start-Process -FilePath ('ms-settings:'+$page)
 for($i=0;$i -lt 15;$i++){
  Start-Sleep -Milliseconds 200
  if(Get-Process SystemSettings -ErrorAction SilentlyContinue){
   break
  }
 }
 try{
  $root=Settings-Root $null
  $title=Find-Heading $root $q.labels
  if($title){return (Ok ('Settings page: '+$title) 'Settings window and page heading')}
 }catch{}
 return @{verified=$false;status='needs_user';text='Page requested. I could not confirm its heading. Check the destination in Settings.'}
}
function Read-Scan($wanted){
 $events=Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational';Id=1000,1001,1002,1005} -MaxEvents 60 -ErrorAction SilentlyContinue
 foreach($ev in $events){
  $xml=[xml]$ev.ToXml()
  $node=$xml.Event.EventData.Data | Where-Object {$_.Name -match '^Scan ?ID$'} | Select-Object -First 1
  if(!$node){continue}
  $id=([string]$node.'#text').Trim('{}')
  if($id -notmatch '^[0-9a-f-]{36}$' -or ($wanted -and $id -ne $wanted)){continue}
  $state=@{1000='running';1001='completed';1002='cancelled';1005='failed'}[[int]$ev.Id]
  $r=Ok ("Defender scan "+$state+" at "+$ev.TimeCreated.ToString('g')+". Check Protection history for findings.") 'Defender operational event'
  $r.status=$state;$r.scanId=$id;$r.record=[string]$ev.RecordId
  return $r
 }
}
function Defender {
 $script:failure='Cannot read Microsoft Defender. Check Windows Security and your active antivirus provider.'
 if($q.task -eq 'status'){
  $last=Read-Scan $q.scanId
  if($last){return $last}
  Fail 'No matching Defender scan event is available. Check Windows Security.'
 }
 $av=Get-MpComputerStatus
 if($q.task -eq 'security'){
  return (Ok ("Defender mode: "+$av.AMRunningMode+". Antivirus enabled: "+$av.AntivirusEnabled+". Real-time protection: "+$av.RealTimeProtectionEnabled+". Definitions updated: "+$av.AntivirusSignatureLastUpdated))
 }
 if(!$av.AntivirusEnabled -or !$av.AMServiceEnabled -or $av.AMRunningMode -match 'Passive'){
  return (Guide windowsdefender 'Defender is inactive. Review your antivirus provider in Windows Security.')
 }
 if($q.task -eq 'signatures'){
  $script:failure='Could not confirm the update. Check protection updates in Windows Security.'
  Update-MpSignature
  $fresh=Get-MpComputerStatus
  return (Ok ('Defender update check completed. Security intelligence version '+$fresh.AntivirusSignatureVersion))
 }
 $last=Read-Scan $null
 if($last.status -eq 'running' -or (Get-Process MpCmdRun -ErrorAction SilentlyContinue)){
  Fail 'A Defender operation may already be active. Check scan status before starting another.'
 }
 $exe=Join-Path $env:ProgramFiles 'Windows Defender\MpCmdRun.exe'
 if(!(Test-Path -LiteralPath $exe)){return (Guide windowsdefender 'Use Virus and threat protection in Windows Security to start the scan.')}
 $type=@{Quick=1;Full=2;Custom=3}[$q.mode]
 if(!$type){Fail 'Unknown scan type.'}
 $params='-Scan -ScanType '+$type
 if($type -eq 3){
  $file=[string]$q.file
  if($file -eq 'Downloads'){$file=(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path}
  elseif($file -in 'Documents','Pictures','Desktop'){
   $file=[Environment]::GetFolderPath(@{Documents='MyDocuments';Pictures='MyPictures';Desktop='DesktopDirectory'}[$file])
  }
  if($file -notmatch '^[a-zA-Z]:\\' -or $file -match '["\x00-\x1f]' -or !(Test-Path -LiteralPath $file)){Fail 'Select an existing local file or folder.'}
  $file=[IO.Path]::GetFullPath($file).TrimEnd('\')
  if($file.Length -lt 3){Fail 'Choose a file or folder, or run a full scan.'}
  $params+=' -File "'+$file+'"'
 }
 $script:failure='Could not verify the scan. Check Windows Security before retrying.'
 $process=Start-Process -FilePath $exe -ArgumentList $params -WindowStyle Hidden -PassThru
 for($i=0;$i -lt 15;$i++){
  Start-Sleep -Milliseconds 600
  $event=Read-Scan $null
  if($event -and $event.record -ne $last.record -and $event.scanId -ne $last.scanId){return $event}
  if($process.HasExited -and $process.ExitCode -ne 0){break}
 }
 return (Guide windowsdefender $script:failure)
}
function Read-Bluetooth {
 $null=[Windows.Devices.Bluetooth.BluetoothDevice,Windows.Devices.Bluetooth,ContentType=WindowsRuntime]
 $null=[Windows.Devices.Enumeration.DeviceInformation,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
 $kind=[Windows.Devices.Enumeration.DeviceInformationCollection,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
 Add-Type -AssemblyName System.Runtime.WindowsRuntime
 $method=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1'}|Select-Object -First 1
 $selector=[Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromPairingState($true)
 $op=[Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($selector,[string[]]@('System.Devices.Aep.IsConnected','System.Devices.BatteryLife'))
 $t=$method.MakeGenericMethod($kind).Invoke($null,@($op))
 if(!$t.Wait(5000)){Fail 'Bluetooth discovery timed out.'}
 foreach($dev in $t.Result){
  if($dev.Name){
   $b=$dev.Properties['System.Devices.BatteryLife']
   $connected=$dev.Properties['System.Devices.Aep.IsConnected']
   @{name=$dev.Name;id=$dev.Id;connected=$connected;battery=$b}
  }
 }
}
function Read-Audio($flow){
 if(!('JarvisAudio' -as [type])){
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MM{}
[ComImport,InterfaceType(ComInterfaceType.InterfaceIsIUnknown),Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
interface EnumAudio{void List(int flow,uint flags,out Devices d);void Default(int flow,int role,out Device d);}
[ComImport,InterfaceType(ComInterfaceType.InterfaceIsIUnknown),Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E")]
interface Devices{void Count(out uint count);void Item(uint i,out Device d);}
[ComImport,InterfaceType(ComInterfaceType.InterfaceIsIUnknown),Guid("D666063F-1587-4E43-81F1-B948E807363F")]
interface Device{void Activate();void Store();void Id([MarshalAs(UnmanagedType.LPWStr)] out string s);}
public class JarvisAudio {
 public static string[] Ids(int flow){
  var e=(EnumAudio)new MM();Devices list;Device d;uint count;
  e.List(flow,1,out list);list.Count(out count);var ids=new string[count+1];
  try{e.Default(flow,1,out d);d.Id(out ids[0]);}catch(COMException){}
  for(uint i=0;i<count;i++){list.Item(i,out d);d.Id(out ids[i+1]);}return ids;
 }
}
'@
 }
 $ids=[JarvisAudio]::Ids($flow)
 for($i=1;$i -lt $ids.Length;$i++){
  $id=$ids[$i]
  $reg='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\'+@('Render','Capture')[$flow]+'\'+($id.Split('.')[-1])+'\Properties'
  $n=(Get-ItemProperty -LiteralPath $reg -ErrorAction SilentlyContinue).'{a45c254e-df1c-4efd-8020-67d146a850e0},14'
  if($n){@{name=[string]$n;id=$id;connected=($ids[0] -eq $id)}}
 }
}
# UI Automation only inside an identified SystemSettings window.
function Settings-Root($page){
 Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
 if($page){Start-Process -FilePath ('ms-settings:'+$page)}
 for($i=0;$i -lt 12;$i++){
  Start-Sleep -Milliseconds 300
  $windows=[Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
  foreach($w in $windows){
   $proc=(Get-Process -Id $w.Current.ProcessId -ErrorAction SilentlyContinue).ProcessName
   if($proc -eq 'SystemSettings' -and !$w.Current.IsOffscreen){Start-Sleep -Milliseconds 750;return $w}
   if($proc -eq 'ApplicationFrameHost'){
    $settings=Get-Process SystemSettings -ErrorAction SilentlyContinue |Select-Object -First 1
    if(!$settings){continue}
    $c=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$settings.Id)
    $child=$w.FindFirst([Windows.Automation.TreeScope]::Descendants,$c)
    if($child){Start-Sleep -Milliseconds 750;return $child}
   }
  }
 }
 Fail 'Open Settings in the foreground and try again.'
}
function Find-Heading($root,$labels){
 $tries=if($q.preferOcr){1}else{4}
 for($i=0;$i -lt $tries;$i++){
  foreach($el in (Elements $root)){
   if($el.Current.IsOffscreen -or $labels -notcontains $el.Current.Name){continue}
   if($el.Current.ControlType.ProgrammaticName -eq 'ControlType.Text' -and
      ($el.Current.AutomationId -match 'Header|Heading|PageTitle|TitleText|Breadcrumb' -or $el.Current.ClassName -match 'Heading')){return $el.Current.Name}
  }
  Start-Sleep -Milliseconds 250
 }
}
function Elements($root){
 $root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition) | Where-Object {$_.Current.Name -and $_.Current.IsEnabled}
}
function Pattern($el,$p){
 $out=$null
 if($el.TryGetCurrentPattern($p,[ref]$out)){return $out}
}
function Switch-Audio($row,$flow){
 if($row.connected){return (Ok ('Default audio device: '+$row.name))}
 $script:failure='Choose the device manually in Sound settings. The default audio device was not verified.'
 $root=Settings-Root sound
 $all=@(Elements $root)
 $opts=@($all | Where-Object {$_.Current.Name -eq $row.name -and $_.Current.ControlType.ProgrammaticName -in 'ControlType.RadioButton','ControlType.ListItem','ControlType.ComboBoxItem'})
 if($opts.Count -eq 0){
  $label=@('Choose your output device','Choose your input device')[$flow]
  $box=@($all | Where-Object {$_.Current.Name -eq $label -and $_.Current.ControlType.ProgrammaticName -eq 'ControlType.ComboBox'})
  if($box.Count -eq 1){
   (Pattern $box[0] ([Windows.Automation.ExpandCollapsePattern]::Pattern)).Expand()
   Start-Sleep -Milliseconds 300
   $opts=@(Elements $root | Where-Object {$_.Current.Name -eq $row.name -and $_.Current.ControlType.ProgrammaticName -in 'ControlType.ListItem','ControlType.ComboBoxItem'})
  }
 }
 if($opts.Count -ne 1){Fail $script:failure}
 $again=@(Read-Audio $flow | Where-Object {$_.name -eq $row.name})
 if($again.Count -ne 1 -or $again[0].id -ne $row.id){Fail 'Audio device changed. Select it again.'}
 (Pattern $opts[0] ([Windows.Automation.SelectionItemPattern]::Pattern)).Select()
 Start-Sleep -Milliseconds 700
 if(([JarvisAudio]::Ids($flow))[0] -ne $row.id){Fail $script:failure}
 return (Ok ('Default audio device: '+$row.name) 'Core Audio default endpoint')
}
function Use-Bluetooth($row){
 $want=$q.task -eq 'connect'
 $verb=if($want){'Connect'}else{'Disconnect'}
 if($null -eq $row.connected -or $row.connected -ne $want){
  $script:failure='Select the device in Bluetooth settings. Windows did not confirm the connection change.'
  $page=if([Environment]::OSVersion.Version.Build -ge 22000){'connecteddevices'}else{'bluetooth'}
  $root=Settings-Root $page
  $items=@(Elements $root | Where-Object {($_.Current.Name -eq $row.name -or $_.Current.Name.StartsWith($row.name+',') -or $_.Current.Name.StartsWith($row.name+' ')) -and $_.Current.ControlType.ProgrammaticName -in 'ControlType.ListItem','ControlType.Group','ControlType.Button'})
  $exact=@($items | Where-Object {$_.Current.Name -eq $row.name -or $_.Current.Name.StartsWith($row.name+',')})
  if($exact.Count -ne 1){Fail $script:failure}
  $item=$exact[0]
  $action=@(Elements $item |Where-Object {$_.Current.Name -eq $verb})
  if(!$action.Count){
   $more=@(Elements $item |Where-Object {$_.Current.Name -match '^(More options|More actions)( for .+)?$'})
   if($more.Count -eq 1){
    (Pattern $more[0] ([Windows.Automation.InvokePattern]::Pattern)).Invoke()
    Start-Sleep -Milliseconds 400
    $action=@(Elements $root | Where-Object {$_.Current.Name -eq $verb -and $_.Current.ControlType.ProgrammaticName -eq 'ControlType.MenuItem'})
   }else{
    $sel=Pattern $item ([Windows.Automation.SelectionItemPattern]::Pattern)
    if($sel){$sel.Select()}else{(Pattern $item ([Windows.Automation.ExpandCollapsePattern]::Pattern)).Expand()}
    Start-Sleep -Milliseconds 400
    $action=@(Elements $item | Where-Object {$_.Current.Name -eq $verb})
   }
  }
  if([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $q.expires){Fail 'Bluetooth approval expired.'}
  if($action.Count -ne 1 -or $action[0].Current.IsOffscreen){Fail $script:failure}
  (Pattern $action[0] ([Windows.Automation.InvokePattern]::Pattern)).Invoke()
  for($i=0;$i -lt 10;$i++){
   Start-Sleep -Milliseconds 700
   $found=@(Read-Bluetooth | Where-Object {$_.id -eq $row.id -and $_.connected -eq $want})
   if($found.Count -eq 1){break}
  }
  if($found.Count -ne 1){Fail $script:failure}
 }
 if(!$want){return (Ok ('Disconnected '+$row.name))}
 $script:failure=$row.name+' connected. Select the audio output manually in Sound settings.'
 for($i=0;$i -lt 5;$i++){
  $audio=@(Read-Audio 0 |Where-Object {$_.name -eq $row.name -or $_.name.Contains('('+$row.name+')') -or $_.name.Contains('('+$row.name+' Stereo)')})
  if($audio.Count){break}
  Start-Sleep -Milliseconds 600
 }
 if($audio.Count -ne 1){return (Guide sound $script:failure)}
 try{$r=Switch-Audio $audio[0] 0;$r.text=$row.name+' connected. '+$r.text;return $r}
 catch{Fail ($row.name+' connected. Check the playback output in Sound settings.')}
}
function Set-Feature{
 $feature=[string]$q.feature
 $page=@{'bluetooth'='bluetooth';'wifi'='network-wifi';'battery saver'='batterysaver';'energy saver'='batterysaver';'night light'='display'}[$feature]
 if(!$page){Fail 'Unknown setting.'}
 $script:failure='Use the switch in Settings. Jarvis could not verify this setting.'
 $root=Settings-Root $page
 $label=if($feature -eq 'wifi'){'Wi-Fi'}else{$feature}
 $items=@(Elements $root | Where-Object {$_.Current.Name -eq $label -and (Pattern $_ ([Windows.Automation.TogglePattern]::Pattern))})
 if($items.Count -ne 1){Fail $script:failure}
 $switch=Pattern $items[0] ([Windows.Automation.TogglePattern]::Pattern)
 $state=if($q.enabled){'On'}else{'Off'}
 if([string]$switch.Current.ToggleState -ne $state){$switch.Toggle();Start-Sleep -Milliseconds 700}
 if([string]$switch.Current.ToggleState -ne $state){Fail $script:failure}
 return (Ok ($label+' is '+$state) 'Toggle state')
}
function Read-Plans {
 Get-CimInstance -Namespace root/cimv2/power -ClassName Win32_PowerPlan | ForEach-Object {
  @{name=$_.ElementName;id=$_.InstanceID;connected=$_.IsActive}
 }
}
function Read-Wifi($current){
 $lines=& "$env:SystemRoot\System32\netsh.exe" wlan show interfaces
 $interfaces=@($lines |ForEach-Object {if($_ -match '^\s*Name\s*:\s*(.+)$'){$Matches[1].Trim()}})
 if($interfaces.Count -ne 1){Fail 'Choose your wireless adapter in Wi-Fi settings. Automatic profile selection requires one adapter and English netsh output.'}
 $active=@($lines |ForEach-Object {if($_ -match '^\s*Profile\s*:\s*(.+)$'){$Matches[1].Trim()}})
 if($current){return $active}
 $profiles=& "$env:SystemRoot\System32\netsh.exe" wlan show profiles
 foreach($line in $profiles){
  if($line -match '^\s*(?:All User|Current User) Profile\s*:\s*(.+)$'){
   $name=$Matches[1].Trim()
   @{name=$name;id=$interfaces[0]+'|'+$name;connected=($active -contains $name)}
  }
 }
}
function Network-Change($row){
 $netsh="$env:SystemRoot\System32\netsh.exe"
 if($q.task -eq 'leave'){
  if(!$row.connected){Fail 'Network changed. Check the active Wi-Fi profile.'}
  $null=& $netsh wlan disconnect
 }else{
  if($row.name -notmatch '^[\p{L}\p{N} ._()-]+$'){Fail 'Select this profile manually in Wi-Fi settings.'}
  $null=& $netsh wlan connect ('name='+$row.name)
 }
 if($LASTEXITCODE -ne 0){Fail 'Windows declined this Wi-Fi change.'}
 for($i=0;$i -lt 8;$i++){
  Start-Sleep -Milliseconds 900
  $active=@(Read-Wifi $true)
  if($q.task -eq 'join' -and $active -contains $row.name){return (Ok ('Connected to '+$row.name))}
  if($q.task -eq 'leave' -and !$active.Count){return (Ok 'Wi-Fi profile disconnected.')}
 }
 Fail 'Check Wi-Fi settings. The network change was not verified.'
}
function Main{
 $task=$q.task
 switch($task){
  'page'{
   if([Environment]::OSVersion.Version.Build -lt $q.minBuild){Fail 'This settings page requires a newer Windows build.'}
   return (Open-Page $q.page)
  }
  'guide'{return (Guide $q.page $q.hint)}
  'toggle'{return (Set-Feature)}
  'battery'{
   Add-Type -AssemblyName System.Windows.Forms
   $b=[Windows.Forms.SystemInformation]::PowerStatus
   if($b.BatteryChargeStatus.ToString() -match 'NoSystemBattery|Unknown' -or $b.BatteryLifePercent -gt 1 -or $b.BatteryLifePercent -lt 0){Fail 'No readable system battery.'}
   $level=[math]::Round(100*$b.BatteryLifePercent)
   $text="Battery $level percent. "+$b.BatteryChargeStatus+'. Power: '+$b.PowerLineStatus
   if($level -le 20 -and $b.PowerLineStatus -eq 'Offline'){$text+='. Consider battery saver or connect a charger.'}
   $r=Ok $text
   $r.low=($level -le 20 -and $b.PowerLineStatus -eq 'Offline')
   return $r
  }
  'displays'{
   Add-Type -AssemblyName System.Windows.Forms
   $screens=@([Windows.Forms.Screen]::AllScreens|ForEach-Object {
    $_.DeviceName+' '+$_.Bounds.Width+' x '+$_.Bounds.Height+' primary: '+$_.Primary
   })
   if(!$screens.Count){Fail 'No displays found.'}
   return (Ok ($screens -join '; '))
  }
  'system'{
   $os=Get-CimInstance Win32_OperatingSystem
   $cpu=Get-CimInstance Win32_Processor|Select-Object -First 1
   if(!$os -or !$cpu){Fail 'No processor or memory information.'}
   $ram=[math]::Round($os.TotalVisibleMemorySize/1MB,1)
   $free=[math]::Round($os.FreePhysicalMemory/1MB,1)
   return (Ok ($os.Caption+'. '+$cpu.Name+'. CPU load '+$cpu.LoadPercentage+" percent. RAM: $free of $ram GB free."))
  }
  'storage'{
   $rows=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3'|ForEach-Object {
    $_.DeviceID+' '+[math]::Round($_.FreeSpace/1GB,1)+' of '+[math]::Round($_.Size/1GB,1)+' GB free.'
   })
   if(!$rows.Count){Fail 'No drive information.'}
   return (Ok (($rows -join ' ')+' Open Storage settings for cleanup options.'))
  }
  'network'{
   $nets=@(Get-NetConnectionProfile |ForEach-Object {$_.InterfaceAlias+': IPv4 '+$_.IPv4Connectivity+', IPv6 '+$_.IPv6Connectivity})
   if(!$nets.Count){return (Guide network-status 'No active network profile. Check your adapter and router.')}
   return (Ok ($nets -join '; '))
  }
  'updates'{
   $script:failure='Windows Update check unavailable. Open Windows Update settings.'
   $search=(New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
   $result=$search.Search('IsInstalled=0 and IsHidden=0')
   if($result.ResultCode -ne 2){Fail $script:failure}
   $r=Ok ([string]$result.Updates.Count+' updates available. Open Windows Update to review installation.')
   $r.detail=@($result.Updates|Select-Object -First 20 -ExpandProperty Title) -join [Environment]::NewLine
   return $r
  }
  'savedWifi'{
   $names=@(Read-Wifi $false | ForEach-Object {$_.name})
   if(!$names.Count){Fail 'No saved profiles reported. Check Known networks.'}
   return (Ok ('Saved Wi-Fi profiles: '+($names -join ', ')))
  }
  'wifi'{
   $lines=& "$env:SystemRoot\System32\netsh.exe" wlan show networks
   $names=@($lines|ForEach-Object {if($_ -match '^\s*SSID \d+\s*:\s*(.+)$'){$Matches[1].Trim()}})
   if(!$names.Count){return (Guide network-wifi 'No networks visible. Check Wi-Fi, location permissions and your wireless adapter.')}
   return (Ok ('Visible networks: '+($names -join ', ')))
  }
 }
 if($task -in 'scan','security','status','signatures'){return (Defender)}
 if($task -in 'brightness','setBrightness'){
  $script:failure='Brightness control unavailable. Use Display settings or your monitor controls.'
  $mon=@(Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness | Where-Object Active)
  if($mon.Count -ne 1){return (Guide display $script:failure)}
  if($task -eq 'brightness'){
   $r=Ok ('Brightness '+$mon[0].CurrentBrightness+' percent.')
   $r.level=$mon[0].CurrentBrightness;$r.display=$mon[0].InstanceName;return $r
  }
  if($q.expectedTarget -and $q.expectedTarget -ne $mon[0].InstanceName){Fail 'Monitor changed. Choose again.'}
  if($q.value -lt 0 -or $q.value -gt 100){Fail 'Invalid brightness.'}
  $methods=@(Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods|Where-Object {$_.InstanceName -eq $mon[0].InstanceName})
  if($methods.Count -ne 1){Fail $script:failure}
  $null=Invoke-CimMethod -InputObject $methods[0] -MethodName WmiSetBrightness -Arguments @{Timeout=[uint32]0;Brightness=[byte]$q.value}
  Start-Sleep -Milliseconds 500
  $now=Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness | Where-Object {$_.InstanceName -eq $mon[0].InstanceName}
  if(!$now -or $now.CurrentBrightness -ne $q.value){Fail $script:failure}
  return (Ok ('Brightness '+$now.CurrentBrightness+' percent.'))
 }
 if($task -in 'connect','disconnect','devices'){
  $script:failure='Cannot read paired Bluetooth devices. Check Bluetooth, adapter drivers and permissions.'
  $rows=@(Read-Bluetooth)
 }elseif($task -in 'input','inputs','output','outputs'){
  $flow=[int]($task -in 'input','inputs')
  $rows=@(Read-Audio $flow)
 }elseif($task -in 'join','leave'){
  $rows=@(Read-Wifi $false|Where-Object {$task -ne 'leave' -or $_.connected})
 }elseif($task -in 'power','plan'){
  $rows=@(Read-Plans)
 }else{Fail 'Unsupported Windows task.'}
 if($q.inspect){return @{rows=$rows}}
 if($q.target -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $q.expires){Fail 'Approval expired. Select the device again.'}
 if($task -in 'devices','outputs','inputs','power'){
  $list=@($rows|ForEach-Object {
   $label=$_.name
   if($_.connected){$label+=if($task -eq 'devices'){' (connected)'}else{' (active)'}}
   if($null -ne $_.battery){$label+=' '+$_.battery+'%'}
   $label
  })
  if(!$list.Count){return (Ok 'No matching devices reported by Windows.')}
  return (Ok ($list -join ', '))
 }
 $selected=@($rows|Where-Object {$_.id -ceq $q.target.id -and $_.name -ceq $q.target.name})
 if($selected.Count -ne 1){Fail 'Device or profile changed. Choose again.'}
 $row=$selected[0]
 if($task -in 'connect','disconnect'){
  if(@($rows|Where-Object {$_.name -eq $row.name}).Count -ne 1){Fail 'Identical names. Choose the device in Bluetooth settings.'}
  return (Use-Bluetooth $row)
 }
 if($task -in 'input','output'){return (Switch-Audio $row $flow)}
 if($task -in 'join','leave'){return (Network-Change $row)}
 if($task -eq 'plan'){
  $plan=Get-CimInstance -Namespace root/cimv2/power -ClassName Win32_PowerPlan|Where-Object {$_.InstanceID -eq $row.id}
  $null=Invoke-CimMethod -InputObject $plan -MethodName Activate
  if(!(Read-Plans|Where-Object {$_.id -eq $row.id -and $_.connected})){Fail 'Power plan change unverified.'}
  return (Ok ('Power plan: '+$row.name))
 }
 Fail 'Unsupported settings request.'
}
try{$result=Main}
catch{$result=@{error=$failure}}
$writer.WriteLine((ConvertTo-Json -InputObject $result -Depth 6 -Compress))
