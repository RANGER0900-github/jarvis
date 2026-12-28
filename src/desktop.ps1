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

function Open-App([string]$app) {
    $system = [Environment]::SystemDirectory
    $targets = @{
        notepad = "$system\notepad.exe"
        calc = "$system\calc.exe"
        paint = "$system\mspaint.exe"
        explorer = "$env:SystemRoot\explorer.exe"
        taskmgr = "$system\Taskmgr.exe"
        snip = "$system\SnippingTool.exe"
        magnify = "$system\Magnify.exe"
        settings = 'ms-settings:'
        display = 'ms-settings:display'
        sound = 'ms-settings:sound'
        bluetooth = 'ms-settings:bluetooth'
        wifi = 'ms-settings:network-wifi'
        mic = 'ms-settings:privacy-microphone'
        camera = 'microsoft.windows.camera:'
        clock = 'ms-clock:'
    }
    $folders = @{
        desktop = 'shell:Desktop'
        downloads = 'shell:Downloads'
        documents = 'shell:Personal'
        music = 'shell:My Music'
        pictures = 'shell:My Pictures'
        videos = 'shell:My Video'
    }
    if ($folders.ContainsKey($app)) {
        Start-Process -FilePath $targets.explorer -ArgumentList ('"' + $folders[$app] + '"')
    } elseif ($targets.ContainsKey($app)) {
        Start-Process -FilePath $targets[$app]
    } else {
        Stop-Request 'That app is not on the launch list.'
    }
    $owners = @{notepad='notepad';calc='CalculatorApp|Calculator|calc';paint='mspaint';taskmgr='Taskmgr';magnify='Magnify';snip='SnippingTool|ScreenClippingHost';explorer='explorer'}
    if ($owners.ContainsKey($app)) {
        Initialize-Desktop
        for ($i=0; $i -lt 20; $i++){
            Start-Sleep -Milliseconds 150
            $ownerId=0
            $h=[Desk]::GetForegroundWindow()
            $null=[Desk]::GetWindowThreadProcessId($h,[ref]$ownerId)
            if ((Get-Process -Id $ownerId -ErrorAction SilentlyContinue).ProcessName -match ('^('+$owners[$app]+')$')) {
                return @{text=$req.title.Substring(5)+' is active.';verified=$true;evidence='foreground process';binding=@{window=$h.ToInt64();owner=$ownerId}}
            }
        }
    }
    return @{text='Launch requested. Check the window.';uncertain=$true}
}

function Initialize-Desktop {
    # This code is compiled from bundled literals. There is no interpolation of user input.
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class Desk {
    [StructLayout(LayoutKind.Sequential)]
    public struct Point { public int X, Y; }
    [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr w);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w, out int process);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr w, int command);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point p);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr w, uint flag);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeoutW(
        IntPtr w, uint msg, IntPtr source, IntPtr command, uint flags, uint timeout, out UIntPtr result);

    public static void SetDpi() {
        try {
            if (SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero)
                SetThreadDpiAwarenessContext(new IntPtr(-3));
        } catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
    }
    public static bool InWindow(IntPtr w, int x, int y) {
        return GetAncestor(WindowFromPoint(new Point { X=x, Y=y }), 2) == w;
    }
    public static bool Media(int code) {
        IntPtr shell = GetShellWindow();
        UIntPtr result;
        return shell != IntPtr.Zero && SendMessageTimeoutW(
            shell, 0x319, shell, new IntPtr(code << 16), 2, 1500, out result) != IntPtr.Zero;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Mouse { public int x,y,data; public uint flags,time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Sequential)]
    struct Key { public ushort vk,scan; public uint flags,time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Explicit)]
    struct Payload {
        [FieldOffset(0)] public Mouse mouse;
        [FieldOffset(0)] public Key key;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Input { public uint kind; public Payload content; }
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] values, int size);
    static bool Send(IntPtr w, Input[] inputs) {
        // Held modifiers, mouse buttons, or a changed target could change the meaning of the action.
        foreach (var key in new [] {1, 2, 4, 16, 17, 18, 91, 92})
            if (GetAsyncKeyState(key) < 0) return false;
        return GetForegroundWindow() == w &&
            SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) == inputs.Length;
    }
    public static bool TypeText(IntPtr w, string text) {
        if (String.IsNullOrEmpty(text) || text.Length > 120) return false;
        Input[] values = new Input[text.Length*2];
        for (int i=0; i<values.Length; i++) {
            char c = text[i/2];
            if (Char.IsControl(c) || c == 0x2028 || c == 0x2029) return false;
            values[i].kind = 1;
            values[i].content.key.scan = c;
            values[i].content.key.flags = i%2 == 0 ? 4u : 6u; // unicode / unicode + key up
        }
        return Send(w, values);
    }
    public static bool Switch(IntPtr w, bool desktop) {
        Input[] values = new Input[4];
        ushort a = (ushort)(desktop ? 0x5B : 0x12), b = (ushort)(desktop ? 0x44 : 9);
        for (int i=0;i<4;i++) {
            values[i].kind = 1;
            values[i].content.key.vk = i==0 || i==3 ? a : b;
            values[i].content.key.flags = i<2 ? 0u : 2u;
            if (desktop && (i==0 || i==3)) values[i].content.key.flags |= 1;
        }
        return Send(w, values);
    }
    public static bool MouseAction(IntPtr w, int x, int y, int wheel) {
        Point p;
        if (wheel == 0 && !SetCursorPos(x,y)) return false;
        if (!GetCursorPos(out p) || p.X!=x || p.Y!=y || !InWindow(w, x,y)) return false;
        Input[] actions = new Input[wheel == 0 ? 2 : 1];
        if (wheel == 0) {
            actions[0].content.mouse.flags = 2;
            actions[1].content.mouse.flags = 4;
        } else {
            actions[0].content.mouse.flags = 0x800;
            actions[0].content.mouse.data = wheel;
        }
        return Send(w, actions);
    }
}
'@
    [Desk]::SetDpi()
}

function Set-Sound {
    # COM slots must follow IMMDeviceEnumerator, IMMDevice and IAudioEndpointVolume vtable order.
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDevices {}
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
interface IDevices {
    void Enumerate();
    void GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
}
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("D666063F-1587-4E43-81F1-B948E807363F")]
interface IDevice {
    void Activate(ref Guid iid, uint context, IntPtr parameters, out IEndpoint endpoint);
    void Store();void Id([MarshalAs(UnmanagedType.LPWStr)]out string id);
}
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
interface IEndpoint {
    void Register(); void Unregister(); void ChannelCount(); void SetLevel();
    void SetMasterVolumeLevelScalar(float value, ref Guid context);
    void GetLevel();
    void GetMasterVolumeLevelScalar(out float value);
    void SetChannel(); void SetChannelScalar(); void GetChannel(); void GetChannelScalar();
    void SetMute([MarshalAs(UnmanagedType.Bool)]bool mute, ref Guid context);
    void GetMute([MarshalAs(UnmanagedType.Bool)]out bool mute);
}
public static class Sound {
    public static string Device;
    public static int Level;
    public static string Apply(string mode, int amount,string expectedId) {
        IDevice device;
        ((IDevices)new MMDevices()).GetDefaultAudioEndpoint(0,1,out device);
        device.Id(out Device);
        if(!String.IsNullOrEmpty(expectedId)&&Device!=expectedId)throw new Exception();
        Guid id = typeof(IEndpoint).GUID;
        IEndpoint endpoint;
        device.Activate(ref id, 23, IntPtr.Zero, out endpoint);
        Guid context = Guid.Empty;
        float value;
        endpoint.GetMasterVolumeLevelScalar(out value);
        if (mode == "mute" || mode == "unmute") endpoint.SetMute(mode == "mute",ref context);
        float expected = value;
        if (mode == "set" || mode == "up" || mode == "down") {
            float next = mode == "set" ? amount / 100f : value + (mode == "up" ? 0.10f : -0.10f);
            expected=Math.Max(0f,Math.Min(1f,next));
            endpoint.SetMasterVolumeLevelScalar(expected,ref context);
            endpoint.GetMasterVolumeLevelScalar(out value);
        }
        bool muted;
        endpoint.GetMute(out muted);
        if (Math.Abs(value-expected)>0.02 || (mode=="mute" && !muted) || (mode=="unmute" && muted)) throw new Exception();
        Level=(int)Math.Round(value*100);
        return "Volume is "  + Math.Round(value*100) + " percent" + (muted ? ", muted." : ".");
    }
}
'@
    $msg=[Sound]::Apply($req.mode,[int]$req.value,[string]$req.expectedTarget)
    return @{verified=$true;evidence='audio endpoint readback';text=$msg;endpoint=[Sound]::Device;level=[Sound]::Level}
}

function Get-WinResult($operation, [type]$resultType) {
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
    if (-not $task.Wait(6500)) { throw 'Windows Runtime operation timed out' }
    return $task.GetAwaiter().GetResult()
}

function Send-Media {
    $names = @{play='Play';pause='Pause';next='SkipNext';previous='SkipPrevious'}
    $codes = @{play=46;pause=47;next=11;previous=12}
    $mode = $req.mode
    try {
        # Windows 10 1809+ exposes discrete controls on the system's active session.
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        $managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
        $manager = Get-WinResult ($managerType::RequestAsync()) $managerType
        $session = $manager.GetCurrentSession()
    } catch { $session = $null }
    if ($session) {
        $method = 'Try' + $names[$mode] + 'Async'
        if (-not (Get-WinResult ($session.$method()) ([bool]))) {
            Stop-Request 'The current player declined that command.'
        }
        if ($mode -in 'play','pause') {
            Start-Sleep -Milliseconds 300
            $state=$session.GetPlaybackInfo().PlaybackStatus.ToString()
            if (($mode -eq 'play' -and $state -eq 'Playing') -or ($mode -eq 'pause' -and $state -eq 'Paused')){
                return @{verified=$true;evidence='media session state';text='Media '+$state+'.'}
            }
        }
        return @{text='Media command accepted. Check playback.';uncertain=$true}
    }
    Initialize-Desktop
    if (-not [Desk]::Media($codes[$mode])) { Stop-Request 'I could not contact a media player.' }
    return @{text = 'Sent the media request to Windows.';uncertain=$true}
}

function Get-Position {
    $point = [Desk+Point]::new()
    if (-not [Desk]::GetCursorPos([ref]$point)) { Stop-Request 'The pointer is not available.' }
    return $point
}

function Get-Target([IntPtr]$window) {
    $ownerId = 0
    $null = [Desk]::GetWindowThreadProcessId($window, [ref]$ownerId)
    $processName = (Get-Process -Id $ownerId).ProcessName
    $target = @{ app=$processName; owner=$ownerId; window=$window.ToInt64() }
    if ($req.op -eq 'screenshot') {
        Add-Type -AssemblyName System.Windows.Forms
        $target.display = [System.Windows.Forms.Screen]::FromHandle($window).DeviceName
        return $target
    }
    if ($processName -match '^(?:cmd|powershell(?:_ise)?|pwsh|WindowsTerminal|conhost|mintty|OpenConsole|Jarvis)$') {
        Stop-Request 'Select a regular application window first.'
    }
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
    if ($req.op -eq 'type') {
        $element = [Windows.Automation.AutomationElement]::FocusedElement
        $info = $element.Current
        $edit = $info.ControlType -eq [Windows.Automation.ControlType]::Edit
        $document = $info.ControlType -eq [Windows.Automation.ControlType]::Document -and $processName -in 'notepad','winword','wordpad'
        if (-not ($edit -or $document) -or $info.ProcessId -ne $ownerId -or -not $info.HasKeyboardFocus) {
            Stop-Request 'Place the caret in a standard text field or Notepad first.'
        }
        $valuePattern = $null
        if ($element.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$valuePattern) -and $valuePattern.Current.IsReadOnly) {
            Stop-Request 'The selected field is read only.'
        }
    } else {
        if ($req.value) {
            $root = [Windows.Automation.AutomationElement]::FromHandle($window)
            $condition = [Windows.Automation.PropertyCondition]::new(
                [Windows.Automation.AutomationElement]::NameProperty, $req.value,
                [Windows.Automation.PropertyConditionFlags]::IgnoreCase)
            $matchesFound = @($root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) |
                Where-Object { -not $_.Current.IsOffscreen -and $_.Current.IsEnabled })
            if ($matchesFound.Count -ne 1) {
                Stop-Request 'I need one visible control with that exact name. Try pointing at it and saying click here.'
            }
            $position = $matchesFound[0].GetClickablePoint()
        } elseif ($req.inspect) { $position = Get-Position }
        else { $position = $req.target }
        $x = [int]$position.X
        $y = [int]$position.Y
        if (-not [Desk]::InWindow($window,$x,$y)) { Stop-Request 'Choose a point inside the active window.' }
        $target.x = $x
        $target.y = $y
        $element = [Windows.Automation.AutomationElement]::FromPoint([Windows.Point]::new($x,$y))
        $info = $element.Current
    }
    if (-not $info -or $info.IsPassword -or $info.IsOffscreen -or -not $info.IsEnabled) {
        Stop-Request 'I cannot interact with a protected or unavailable control.'
    }
    # Compare UI Automation identity and label without returning the label to the app.
    $runtimeId = $element.GetRuntimeId()
    if (-not $runtimeId) { Stop-Request 'Windows could not identify this control reliably.' }
    $identity = ($runtimeId -join ',') + ':' + $info.ProcessId + ':' + $info.Name
    if ($req.op -eq 'type') {
        $identity += ':' + ([Windows.Automation.AutomationElement]::FromHandle($window)).Current.Name
        if ($valuePattern) { $identity += ':' + $valuePattern.Current.Value }
    }
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $target.token = [Convert]::ToBase64String($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($identity))) }
    finally { $hash.Dispose() }
    return $target
}

function Get-AccessibilityText([IntPtr]$window) {
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
    $root = [Windows.Automation.AutomationElement]::FromHandle($window)
    $text = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Text)
    $document = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Document)
    $edit = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Edit)
    $condition = [Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]@($text,$document,$edit))
    $elements = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
    $lines = [Text.StringBuilder]::new()
    foreach ($element in $elements) {
        if ($lines.Length -ge 16000) { break }
        try {
            $info = $element.Current
            if ($info.IsOffscreen -or $info.IsPassword) { continue }
            if ($info.ControlType -eq [Windows.Automation.ControlType]::Text) {
                $null = $lines.AppendLine($info.Name)
            } else {
                $pattern = $null
                if ($element.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern, [ref]$pattern)) {
                    foreach ($range in $pattern.GetVisibleRanges()) {
                        if ($lines.Length -ge 16000) { break }
                        $null = $lines.AppendLine($range.GetText(16000 - $lines.Length))
                    }
                }
            }
        } catch { continue } # A control may disappear during traversal.
    }
    return $lines.ToString().Trim()
}

function Get-OcrText($bitmap) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $engine = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]::TryCreateFromUserProfileLanguages()
    if (-not $engine) { throw 'OCR language unavailable' }
    $width = $bitmap.Width
    $height = $bitmap.Height
    $region = [Drawing.Rectangle]::new(0,0,$width,$height)
    $pixels = $bitmap.LockBits($region, [Drawing.Imaging.ImageLockMode]::ReadOnly, [Drawing.Imaging.PixelFormat]::Format32bppRgb)
    try {
        $data = [byte[]]::new($width * $height * 4)
        [Runtime.InteropServices.Marshal]::Copy($pixels.Scan0, $data, 0, $data.Length)
    } finally { $bitmap.UnlockBits($pixels) }
    $buffer = [Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($data)
    $format = [Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics.Imaging,ContentType=WindowsRuntime]::Bgra8
    $alpha = [Windows.Graphics.Imaging.BitmapAlphaMode,Windows.Graphics.Imaging,ContentType=WindowsRuntime]::Ignore
    $image = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]::CreateCopyFromBuffer(
        $buffer, $format, $width, $height, $alpha)
    try {
        $result = Get-WinResult ($engine.RecognizeAsync($image)) ([Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime])
        return ($result.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine
    } finally { $image.Dispose() }
}

function Read-Display([IntPtr]$window) {
    if (-not $req.windowOnly) {
        try {
            Add-Type -AssemblyName System.Windows.Forms,System.Drawing
            $bounds = [System.Windows.Forms.Screen]::FromHandle($window).Bounds
            $bitmap = [Drawing.Bitmap]::new($bounds.Width,$bounds.Height,[Drawing.Imaging.PixelFormat]::Format32bppRgb)
            try {
                $graphics = [Drawing.Graphics]::FromImage($bitmap)
                try { $graphics.CopyFromScreen($bounds.Location, [Drawing.Point]::Empty, $bounds.Size) }
                finally { $graphics.Dispose() }
                if ($req.op -eq 'screenshot') {
                    $folder = [Environment]::GetFolderPath([Environment+SpecialFolder]::MyPictures)
                    if (-not $folder) { Stop-Request 'Your Pictures folder is unavailable.' }
                    $file = Join-Path $folder ('Jarvis ' + (Get-Date -Format 'yyyy-MM-dd HH-mm-ss-fff') + '.png')
                    $bitmap.Save($file, [Drawing.Imaging.ImageFormat]::Png)
                    if ((Get-Item -LiteralPath $file).Length -lt 8){Stop-Request 'Empty screenshot.'}
                    return @{verified=$true;evidence='saved image';text='Screenshot saved to Pictures.'; detail=$file}
                }
                $content = Get-OcrText $bitmap
                if ([Desk]::GetForegroundWindow() -ne $window) { Stop-Request 'Window changed. Read the screen again.' }
                if ($content) { return @{ verified=$true; evidence='OCR readback'; text='Screen text'; detail=$content.Substring(0,[Math]::Min(16000,$content.Length)) } }
            } finally { $bitmap.Dispose() }
        } catch {
            if ($req.op -eq 'screenshot') { Stop-Request 'I could not save a screenshot to Pictures.' }
        }
    }
    # Some editions lack OCR languages, and unpackaged Win32 apps may not have WinRT OCR.
    $content = Get-AccessibilityText $window
    if (-not $content) { Stop-Request 'I could not find readable text. Open a text window and try again.' }
    if ([Desk]::GetForegroundWindow() -ne $window) { Stop-Request 'Window changed. Read the screen again.' }
    return @{verified=$true;evidence='accessibility readback';text='Accessible text in the active window'; detail=$content.Substring(0,[Math]::Min(16000,$content.Length))}
}

function Invoke-Request {
    switch ($req.op) {
        'launch' { return Open-App $req.app }
        'volume' { return Set-Sound }
        'media' { return Send-Media }
    }
    Initialize-Desktop
    $window = [Desk]::GetForegroundWindow()
    if ($window -eq [IntPtr]::Zero) { Stop-Request 'Select a window first.' }
    if ($req.binding -or $req.expectedApp) {
        $ownerId=0
        $null=[Desk]::GetWindowThreadProcessId($window,[ref]$ownerId)
        if (($req.binding -and ($req.binding.window -ne $window.ToInt64() -or $req.binding.owner -ne $ownerId)) -or
            ($req.expectedApp -and (Get-Process -Id $ownerId).ProcessName -ne $req.expectedApp)) { Stop-Request 'The active app changed. Select the requested window first.' }
    }
    if ($req.op -eq 'context') {
        $state=0
        $ownerId=0
        $null=[Desk]::GetWindowThreadProcessId($window,[ref]$ownerId)
        $name=(Get-Process -Id $ownerId).ProcessName.ToLowerInvariant()
        $quiet=([Desk]::SHQueryUserNotificationState([ref]$state) -ne 0 -or $state -in 1,2,3,4,6)
        if ($name -in 'teams','ms-teams','zoom','webex','discord','obs64','vlc','mpv','powerpnt') {$quiet=$true}
        if ($name -in $req.excluded) {$quiet=$true}
        $apps=@{notepad='Notepad';mspaint='Paint';calculatorapp='Calculator';calculator='Calculator';calc='Calculator';explorer='File Explorer';windowsalarms='Clock';systemsettings='Windows Settings';snippingtool='Snipping Tool'}
        $eligible=''
        if (!$quiet -and $apps.ContainsKey($name) -and $req.learn) {
            Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
            $el=[Windows.Automation.AutomationElement]::FocusedElement
            if ($el -and !$el.Current.IsPassword -and $el.Current.ProcessId -eq $ownerId){$eligible=$apps[$name]}
        }
        return @{quiet=$quiet;app=$eligible}
    }
    if ($req.op -in 'type','click','screenshot') {
        $target = Get-Target $window
        if ($req.inspect) { return $target }
        foreach ($key in $target.Keys) {
            if ($target[$key] -cne $req.target.$key) { Stop-Request 'The approved target changed. Please try again.' }
        }
        if ([Desk]::GetForegroundWindow() -ne $window -or [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $req.expires) {
            Stop-Request 'The approval expired or the active window changed.'
        }
    }
    switch ($req.op) {
        'type' {
            $field=[Windows.Automation.AutomationElement]::FocusedElement
            $original=$null
            $before=$null
            if ($field.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$original)) {$before=$original.Current.Value}
            if ([Desk]::TypeText($window,$req.value)) {
                Start-Sleep -Milliseconds 140
                $el=[Windows.Automation.AutomationElement]::FocusedElement
                if ($el -and $null -ne $before -and ($field.Equals($el)) -and !$el.Current.IsPassword -and $el.Current.ProcessId -eq $target.owner -and [Desk]::GetForegroundWindow() -eq $window) {
                    $pattern=$null
                    if ($el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -and $pattern.Current.Value -cne $before -and $pattern.Current.Value.Contains($req.value)) {return @{text='Text present in the selected field.';verified=$true;evidence='field readback'}}
                }
                return @{text='Text sent. Check the field.';uncertain=$true}
            }
        }
        'click' {
            if ([Desk]::MouseAction($window,$target.x,$target.y,0)) { return @{text='Click sent. Check the result.';uncertain=$true} }
        }
        'scroll' {
            $ownerId=0
            $null=[Desk]::GetWindowThreadProcessId($window,[ref]$ownerId)
            $point = Get-Position
            $delta = if ($req.direction -eq 'up') {360} else {-360}
            $pattern=$null
            try {
                Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
                $el=[Windows.Automation.AutomationElement]::FromPoint([Windows.Point]::new($point.X,$point.Y))
                for($i=0;$el -and $i -lt 10;$i++) {
                    if ($el.Current.ProcessId -ne $ownerId) {break}
                    if ($el.TryGetCurrentPattern([Windows.Automation.ScrollPattern]::Pattern,[ref]$pattern)) {break}
                    $el=[Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($el)
                }
                if($pattern){$start=$pattern.Current.VerticalScrollPercent}
            } catch {$pattern=$null}
            if ([Desk]::MouseAction($window,$point.X,$point.Y,$delta)) {
                if($pattern -and $start -ge 0) {
                    try {
                        $stable=0
                        foreach($ms in 120,180,230){
                            Start-Sleep -Milliseconds $ms
                            $end=$pattern.Current.VerticalScrollPercent
                            if ([Desk]::GetForegroundWindow() -ne $window -or $el.Current.IsOffscreen) {break}
                            if ($end -ge 0 -and ($start-$end)*$delta -gt 0){$stable++}else{$stable=0}
                            if($stable -ge 2){return @{verified=$true;evidence='scroll position read twice';text='Scrolled '+$req.direction+'.'}}
                        }
                    } catch {}
                }
                return @{text='Scroll sent. Check the page.';uncertain=$true} }
            Stop-Request 'Place your pointer inside the active window first.'
        }
        'window' {
            $modes = @{minimize=6;maximize=3;restore=9}
            if ([Desk]::ShowWindowAsync($window,$modes[$req.mode])) {
                Start-Sleep -Milliseconds 350
                $mode=if ([Desk]::IsIconic($window)) {'minimize'} elseif ([Desk]::IsZoomed($window)) {'maximize'} else {'restore'}
                if ($mode -eq $req.mode){return @{text='Window updated.';verified=$true;evidence='window state'}}
                return @{text='Check the window.';uncertain=$true}
            }
        }
        'switch' { if ([Desk]::Switch($window,$false)) { Start-Sleep -Milliseconds 300;return @{text='Window switch requested.';evidence='foreground handle changed';verified=([Desk]::GetForegroundWindow() -ne $window)} } }
        'showDesktop' { if ([Desk]::Switch($window,$true)) { return @{text='Desktop toggle sent.';uncertain=$true} } }
        'read' { return Read-Display $window }
        'screenshot' { return Read-Display $window }
    }
    Stop-Request 'Windows blocked the action. Release held keys and use a regular, non-administrator window.'
}

$failure = 'Windows could not complete that desktop action.'
try {
    $result = Invoke-Request
} catch {
    $result = @{error=$failure}
}
$writer.WriteLine((ConvertTo-Json -InputObject $result -Compress -Depth 4))
