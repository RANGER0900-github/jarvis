# Read-only fallback for the foreground Windows Settings heading. The caller
# prepends the same WinRT OCR functions used for an explicit screen reading.
$ErrorActionPreference='Stop'
$utf=[Text.UTF8Encoding]::new($false)
$reader=[IO.StreamReader]::new([Console]::OpenStandardInput(),$utf)
$writer=[IO.StreamWriter]::new([Console]::OpenStandardOutput(),$utf)
$writer.AutoFlush=$true
$q=ConvertFrom-Json -InputObject ($reader.ReadToEnd())
function Observe {
 Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing,WindowsBase
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Observation {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpi);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
}
'@
 $null=[Observation]::SetThreadDpiAwarenessContext([IntPtr](-4))
 $h=[Observation]::GetForegroundWindow()
 if(!$h.ToInt64()){throw 'focus'}
 $w=[Windows.Automation.AutomationElement]::FromHandle($h)
 $p=Get-Process -Id $w.Current.ProcessId
 if($p.ProcessName -ne 'SystemSettings' -or $p.Path -ine "$env:windir\ImmersiveControlPanel\SystemSettings.exe"){throw 'target'}
 $rect=$w.Current.BoundingRectangle
 if($rect.Width -gt 8192 -or $rect.Height -gt 4320 -or $rect.Width -lt 200){throw 'bounds'}
 $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Text)
 $matches=@($w.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
   $r=$_.Current.BoundingRectangle
   !$_.Current.IsOffscreen -and !$_.Current.IsPassword -and $r.Top -ge $rect.Top -and $r.Top -lt ($rect.Top+250) -and
     $r.Height -ge 18 -and $r.Height -le 115 -and $r.Width -gt 25 -and $r.Width -le 920 -and
     ($_.Current.AutomationId -match 'PageTitle|Heading|Breadcrumb|TitleText' -or $_.Current.ClassName -match 'Heading')
 })
 if($matches.Count -ne 1){throw 'heading'}
 $el=$matches[0]
 $box=$el.Current.BoundingRectangle
 if(!$rect.Contains($box)){throw 'crop'}
 $crop=[Drawing.Rectangle]::new([int]($box.X-$rect.X),[int]($box.Y-$rect.Y),[int]$box.Width,[int]$box.Height)
 $bitmap=[Drawing.Bitmap]::new([int]$rect.Width,[int]$rect.Height,[Drawing.Imaging.PixelFormat]::Format32bppRgb)
 try{
   $g=[Drawing.Graphics]::FromImage($bitmap)
   $dc=$g.GetHdc()
   try{if(![Observation]::PrintWindow($h,$dc,2)){throw 'capture'}}
   finally{$g.ReleaseHdc($dc);$g.Dispose()}
   $header=$bitmap.Clone($crop,[Drawing.Imaging.PixelFormat]::Format32bppRgb)
   try{
    $text=''
    try{$text=(Get-OcrText $header).Trim()}catch{}
    if([Observation]::GetForegroundWindow() -ne $h -or !$box.Equals($el.Current.BoundingRectangle) -or !$rect.Equals($w.Current.BoundingRectangle)){throw 'changed'}
    if($text -and $q.labels -contains $text){return @{verified=$true;text='Windows Settings: '+$text;evidence='Settings window and OCR heading'}}
    # Upload is separately gated in the host. No full-window pixels leave this process.
    if($q.preview -and $el.Current.Name -match '^[a-zA-Z /&-]{3,60}$' -and $q.labels -contains $el.Current.Name){
      $stream=[IO.MemoryStream]::new()
      try{$header.Save($stream,[Drawing.Imaging.ImageFormat]::Jpeg);return @{preview=[Convert]::ToBase64String($stream.ToArray())}}
      finally{$stream.Dispose()}
    }
   }finally{$header.Dispose()}
 }finally{$bitmap.Dispose()}
 return @{verified=$false}
}
try{$result=Observe}catch{$result=@{verified=$false}}
$writer.WriteLine((ConvertTo-Json -InputObject $result -Compress))
