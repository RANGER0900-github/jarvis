# Windows PowerShell 5.1. The parent supplies one UTF-8 JSON document on stdin.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# A windowless Electron parent supplies pipes and may have no console code page.
$utf8 = [Text.UTF8Encoding]::new($false)
$reader = [IO.StreamReader]::new([Console]::OpenStandardInput(), $utf8)
$writer = [IO.StreamWriter]::new([Console]::OpenStandardOutput(), $utf8)
$writer.AutoFlush = $true
$req = ConvertFrom-Json -InputObject ($reader.ReadToEnd())

function Stop-Request([string]$message) {
    $script:failure = $message
    throw $message
}

# Local Windows Shell and UI Automation adapter. No user string is a program, path or verb.
function Initialize-Apps {
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
    Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AppDesk {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out int id);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int op);
    [DllImport("user32.dll")] private static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr h,StringBuilder s,int max);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr h,int index);
    [DllImport("user32.dll")] private static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,IntPtr w,IntPtr l,uint flags,uint ms,out IntPtr result);
    // Some providers report classic controls as generic panes. Only recognize
    // native automatic checkboxes, never infer a control type from its text.
    public static bool IsCheck(IntPtr parent, IntPtr child) {
        if(child==IntPtr.Zero || !IsChild(parent,child)) return false;
        var s=new StringBuilder(256);
        GetClassName(child,s,256);
        return s.ToString().Equals("Button",StringComparison.OrdinalIgnoreCase) && (GetWindowLong(child,-16)&15)==3;
    }
    public static string CheckState(IntPtr parent, IntPtr child,bool click) {
        IntPtr result;
        if (!IsCheck(parent,child) || GetForegroundWindow()!=parent ||
            SendMessageTimeout(child,click?0xf5u:0xf0u,IntPtr.Zero,IntPtr.Zero,2,750,out result)==IntPtr.Zero)
            throw new InvalidOperationException("Checkbox unavailable.");
        return result.ToInt64()==0?"Off":result.ToInt64()==1?"On":"Indeterminate";
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    private static extern int GetApplicationUserModelId(IntPtr handle,ref uint n,StringBuilder s);
    public static string AppId(IntPtr handle) {
        uint n=1024;
        var s=new StringBuilder((int)n);
        return GetApplicationUserModelId(handle,ref n,s)==0?s.ToString():"";
    }
}
'@
}
function Binding([IntPtr]$h) {
    $owner=0
    $null=[AppDesk]::GetWindowThreadProcessId($h,[ref]$owner)
    if (!$owner) { Stop-Request 'Window unavailable.' }
    return @{owner=$owner;window=$h.ToInt64()}
}
function Check-Target($target) {
    if ($req.inspect) { return }
    if (!$req.target -or [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $req.expires) {Stop-Request 'Approval expired. Try again.'}
    foreach ($k in $target.Keys) {
        if ($target[$k] -cne $req.target.$k) {Stop-Request 'The app or control changed. Inspect it again.'}
    }
}
function Check-Active($b) {
    $now=Binding ([AppDesk]::GetForegroundWindow())
    foreach ($expected in @($b,$req.binding)) {
        if ($expected -and ($now.window -ne $expected.window -or $now.owner -ne $expected.owner)) {
            Stop-Request 'The active window changed. Switch back and try again.'
        }
    }
}
function Summary($heading,$lines) {
    $rows=@($lines | Select-Object -First 120)
    if (!$rows.Count) { Stop-Request 'No matching visible items. Some Windows apps do not expose accessible controls.' }
    $detail=($rows -join [Environment]::NewLine)
    return @{text=$heading+'. Showing '+$rows.Count+' items.';detail=$detail.Substring(0,[Math]::Min(14000,$detail.Length));verified=$true;evidence='local Windows inventory';private=$true}
}
function Registered-Apps($shell) {
    $folder=$shell.NameSpace('shell:AppsFolder')
    if (!$folder) { Stop-Request 'Windows app registration is unavailable.' }
    foreach ($entry in $folder.Items()) {
        $label=[string]$entry.Name
        if (!$label -or $label.Length -gt 120 -or $label -match '[\x00-\x1f]|\b(uninstall|remove|cmd|terminal|powershell|pwsh|command prompt|regedit|registry editor|shutdown|script host)\b') {continue}
        $id=[string]$entry.Path
        if (!$id) {continue}
        [pscustomobject]@{label=$label;id=$id;entry=$entry}
    }
}
function Open-Registered($shell) {
    $catalog=@(Registered-Apps $shell)
    if ($req.op -eq 'apps') {return Summary 'Registered Windows apps' ($catalog.label | Sort-Object -Unique)}
    $found=@($catalog | Where-Object {$_.label -eq $req.value})
    if (!$found.Count -and $req.alternative) {$found=@($catalog | Where-Object {$_.label -eq $req.alternative})}
    if ($found.Count -ne 1) {
        $near=@($catalog | Where-Object {$_.label.IndexOf($req.value,[StringComparison]::OrdinalIgnoreCase) -ge 0} | Select-Object -First 6 -ExpandProperty label)
        if ($near.Count) { Stop-Request ('Choose a unique installed app by its full name. Matches include '+($near -join ', ')) }
        Stop-Request 'No exact app match. Say "show installed apps" and try its Windows display name.'
    }
    $a=$found[0]
    $path=[string]$a.entry.ExtendedProperty('System.Link.TargetParsingPath')
    if (!$path -and $a.id -match '^[A-Z]:\\.*\.exe$') {$path=$a.id}
    if ($path -match '(?:^|\\)(?:cmd|powershell(?:_ise)?|pwsh|wscript|cscript|mshta|regedit|rundll32|shutdown|msiexec)\.exe$') {Stop-Request 'Choose a regular desktop app.'}
    $target=@{app=$a.label;identity=$a.id;destination=$path}
    if ($req.inspect) {return $target}
    Check-Target $target
    $a.entry.InvokeVerb()
    for ($i=0;$i -lt 35;$i++){
        Start-Sleep -Milliseconds 160
        $h=[AppDesk]::GetForegroundWindow()
        if (!$h.ToInt64()) {continue}
        $b=Binding $h
        try {
            $proc=Get-Process -Id $b.owner
            if (($path -and $proc.Path -eq $path) -or ([AppDesk]::AppId($proc.Handle) -eq $a.id)) {
                Check-Active $b
                return @{verified=$true;evidence='foreground application identity';binding=$b;text=$a.label+' is active.'}
            }
        } catch {continue}
    }
    return @{uncertain=$true;text='Launch requested. Check the app window before continuing.'}
}
function App-Windows {
    $root=[Windows.Automation.AutomationElement]::RootElement
    $windows=$root.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
    $wins=@(for ($index=0;$index -lt $windows.Count;$index++) {
        $el=$windows[$index]
        try {
            $info=$el.Current
            if (!$info.NativeWindowHandle -or !$info.Name -or $info.IsPassword -or ($info.IsOffscreen -and ![AppDesk]::IsIconic([IntPtr]$info.NativeWindowHandle))) {continue}
            $name=(Get-Process -Id $info.ProcessId).ProcessName
            if ($name -in 'Jarvis','ShellExperienceHost','SearchHost') {continue}
            $title=$info.Name
            $label=($title -split " - | $([char]0x2014) ")[-1]
            [pscustomobject]@{name=$name;title=$title;label=$label;handle=$info.NativeWindowHandle;owner=$info.ProcessId}
        } catch {continue}
    })
    # Some Windows hosts expose a main HWND without an accessible UIA desktop tree.
    if (!$wins.Count) {
        $wins=@(foreach ($proc in Get-Process) {
            try {
                if (!$proc.MainWindowHandle.ToInt64() -or !$proc.MainWindowTitle -or $proc.ProcessName -in 'Jarvis','ShellExperienceHost','SearchHost') {continue}
                [pscustomobject]@{name=$proc.ProcessName;title=$proc.MainWindowTitle;label=$proc.ProcessName;handle=$proc.MainWindowHandle.ToInt64();owner=$proc.Id}
            } catch {continue}
        })
    }
    if ($req.op -eq 'windows') {return Summary 'Open windows' ($wins | ForEach-Object {$_.name+' - '+$_.title})}
    $found=@($wins | Where-Object {$_.title -eq $req.value})
    if (!$found.Count) {$found=@($wins | Where-Object {$_.name -eq $req.value -or $_.label -eq $req.value -or ($req.value -eq 'File Explorer' -and $_.name -eq 'explorer')})}
    if ($found.Count -ne 1) {Stop-Request 'Say "list open windows" and choose one exact title or unique app name.'}
    $w=$found[0]
    $b=Binding ([IntPtr]$w.handle)
    $target=@{app=$w.title;owner=$w.owner;window=$w.handle}
    if ($req.inspect) {return $target}
    Check-Target $target
    if ($b.owner -ne $w.owner) {Stop-Request 'Window changed.'}
    if ([AppDesk]::IsIconic([IntPtr]$w.handle)) {$null=[AppDesk]::ShowWindowAsync([IntPtr]$w.handle,9);Start-Sleep -Milliseconds 200}
    $null=[AppDesk]::SetForegroundWindow([IntPtr]$w.handle)
    Start-Sleep -Milliseconds 200
    Check-Active $b
    return @{binding=$b;verified=$true;evidence='foreground window';text=$w.name+' is active.'}
}
function Explorer($shell) {
    if ($req.op -eq 'launch') {
        $folders=@{downloads='shell:Downloads';desktop='shell:Desktop';music='shell:My Music';videos='shell:My Video';pictures='shell:My Pictures';documents='shell:Personal'}
        if (!$folders.ContainsKey($req.app)) {Stop-Request 'Unsupported folder.'}
        $dir=$shell.NameSpace($folders[$req.app])
        if (!$dir) {Stop-Request 'Folder unavailable.'}
        $path=$dir.Self.Path
        $shell.Explore($folders[$req.app])
    }
    for ($i=0;$i -lt 25;$i++) {
        if ($req.op -eq 'launch') {Start-Sleep -Milliseconds 160}
        $h=[AppDesk]::GetForegroundWindow()
        $tabs=@($shell.Windows() | Where-Object {$_.HWND -eq $h.ToInt64() -and $_.FullName -match '\\explorer\.exe$'})
        if ($tabs.Count -eq 1) {
            $tab=$tabs[0]
            $b=Binding $h
            if ($path) {
                if ($tab.Document.Folder.Self.Path -ne $path) {continue}
                Check-Active $b
                return @{verified=$true;evidence='active Explorer folder';binding=$b;text=$req.app+' is open.'}
            }
            Check-Active $b
            $before=$tab.Document.Folder.Self.Path
            $names=@($tab.Document.Folder.Items() | Where-Object {
                !$req.value -or $_.Name.IndexOf($req.value,[StringComparison]::OrdinalIgnoreCase) -ge 0
            } | Select-Object -First 120 | ForEach-Object {$_.Name})
            Check-Active $b
            if ($before -ne $tab.Document.Folder.Self.Path) {Stop-Request 'Folder changed.'}
            if (!$names.Count) {return @{verified=$true;text='No matching items in the current folder.';private=$true;evidence='Explorer folder inventory'}}
            return Summary 'Current folder' $names
        }
        if (!$path) {break}
    }
    Stop-Request 'I need one active File Explorer window with a single identifiable folder.'
}
function App-Controls {
    $h=[AppDesk]::GetForegroundWindow()
    $b=Binding $h
    Check-Active $b
    $name=(Get-Process -Id $b.owner).ProcessName
    if ($name -match '^(cmd|powershell(?:_ise)?|pwsh|WindowsTerminal|conhost|mintty|OpenConsole|Jarvis|CredentialUIBroker|consent)$') {Stop-Request 'Select a regular app window.'}
    $root=[Windows.Automation.AutomationElement]::FromHandle($h)
    # UIA ControlType IDs are stable across display languages and providers.
    $roles=@{50004='field';50003='field';50011='menu';50019='tab';50000='button';50002='checkbox';50007='item';50024='item';50013='item';50005='link';50031='button'}
    $isList=$req.op -eq 'inspectApp'
    $condition=[Windows.Automation.Condition]::TrueCondition
    if (!$isList) {
        $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$req.value,[Windows.Automation.PropertyConditionFlags]::IgnoreCase)
    }
    $rows=[Collections.Generic.List[string]]::new()
    $elements=$root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)
    $matchesFound=@(for ($index=0;$index -lt $elements.Count;$index++) {
        $el=$elements[$index]
        try {
            $info=$el.Current
            if ($info.IsPassword -or $info.IsOffscreen -or !$info.IsEnabled -or !$info.Name -or $info.Name.Length -gt 120) {continue}
            $role=$roles[[int]$info.ControlType.Id]
            if (!$role -and [AppDesk]::IsCheck($h,[IntPtr]$info.NativeWindowHandle)) {$role='checkbox'}
            if (!$role -or $info.Name -match 'password|passcode|secret|token|one.time|\b(otp|pin|cvv)\b') {continue}
            if ($isList) {
                if ($info.Name -match '[\x00-\x1f]') {continue}
                $rows.Add($role+' '+$info.Name)
                if ($rows.Count -ge 100) {break}
            } elseif ($req.role -eq 'control' -or $req.role -eq $role -or ($req.role -in 'file','folder' -and $role -eq 'item' -and $name -eq 'explorer')) {$el}
        } catch {continue}
    })
    Check-Active $b
    if ($isList) {return Summary ($name+' controls') ($rows.ToArray())}
    if ($matchesFound.Count -ne 1) {Stop-Request 'I need one enabled control with that exact label. Say "list app controls".'}
    $el=$matchesFound[0]
    $id=$el.GetRuntimeId()
    if (!$id) {Stop-Request 'No stable control identity.'}
    $target=@{app=$name;window=$b.window;owner=$b.owner;identity=($id -join ',');label=$el.Current.Name;title=$root.Current.Name}
    $native=$false
    $child=[IntPtr]$el.Current.NativeWindowHandle
    $pattern=$null
    switch ($req.verb) {
        'focus' {if (!$el.Current.IsKeyboardFocusable) {Stop-Request 'This control cannot receive focus.'}}
        'select' {
            if (!$el.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)) {Stop-Request 'This item does not support selection.'}
        }
        {$_ -in 'check','uncheck'} {
            if ($el.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$pattern)) {
                $target.state=[string]$pattern.Current.ToggleState
            } elseif ([AppDesk]::IsCheck($h,$child)) {
                $native=$true
                $target.state=[AppDesk]::CheckState($h,$child,$false)
                $target.child=$child.ToInt64()
            } else {Stop-Request 'This item cannot be toggled.'}
            if ($target.state -eq 'Indeterminate') {Stop-Request 'The checkbox has a mixed state.'}
            $desired=if ($req.verb -eq 'check') {'On'} else {'Off'}
        }
        {$_ -in 'expand','collapse'} {
            if (!$el.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$pattern)) {Stop-Request 'This item cannot expand or collapse.'}
            $target.state=[string]$pattern.Current.ExpandCollapseState
            $desired=if ($req.verb -eq 'expand') {'Expanded'} else {'Collapsed'}
        }
        default {Stop-Request 'Unsupported action.'}
    }
    if ($req.inspect) {return $target}
    Check-Target $target
    Check-Active $b
    if ($el.Current.IsPassword -or $el.Current.IsOffscreen -or !$el.Current.IsEnabled -or $el.Current.Name -cne $target.label) {Stop-Request 'Control changed.'}
    switch ($req.verb) {
        'focus' {$el.SetFocus()}
        'select' {if (!$pattern.Current.IsSelected) {$pattern.Select()}}
        {$_ -in 'check','uncheck'} {if ($target.state -ne $desired) {
            if ($native) {$null=[AppDesk]::CheckState($h,$child,$true)} else {$pattern.Toggle()}
        }}
        'expand' {if ($target.state -ne $desired) {$pattern.Expand()}}
        'collapse' {if ($target.state -ne $desired) {$pattern.Collapse()}}
    }
    for ($i=0;$i -lt 8;$i++) {
        Start-Sleep -Milliseconds 100
        Check-Active $b
        $ok=switch ($req.verb) {
            'focus' {$el.Current.HasKeyboardFocus}
            'select' {$pattern.Current.IsSelected}
            {$_ -in 'check','uncheck'} {if ($native) {[AppDesk]::CheckState($h,$child,$false) -eq $desired} else {[string]$pattern.Current.ToggleState -eq $desired}}
            default {[string]$pattern.Current.ExpandCollapseState -eq $desired}
        }
        if ($ok) {return @{verified=$true;evidence='Windows control state';text=$req.title+' - verified in '+$name+'.';binding=$b}}
    }
    return @{uncertain=$true;text='Check the control state.'}
}
$failure='Windows could not inspect this app. Open a regular window and try again.'
try {
    Initialize-Apps
    $result=switch ($req.op) {
        {$_ -in 'apps','activate'} {Open-Registered (New-Object -ComObject Shell.Application)}
        {$_ -in 'windows','switchApp'} {App-Windows}
        {$_ -in 'control','inspectApp'} {App-Controls}
        {$_ -in 'launch','folderItems'} {Explorer (New-Object -ComObject Shell.Application)}
        default {Stop-Request 'Unsupported Windows app request.'}
    }
} catch {$result=@{error=$failure}}
$writer.WriteLine((ConvertTo-Json -InputObject $result -Compress -Depth 5))
