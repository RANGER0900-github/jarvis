# Use a local Windows desktop voice if the renderer has no usable speech service.
# The command line contains only the bundled source. User text is JSON on stdin.
$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
$reader = [IO.StreamReader]::new([Console]::OpenStandardInput(), $utf8)
$writer = [IO.StreamWriter]::new([Console]::OpenStandardOutput(), $utf8)
$writer.AutoFlush = $true
$req = ConvertFrom-Json -InputObject ($reader.ReadToEnd())
Add-Type -AssemblyName System.Speech
$speech = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $voices = @($speech.GetInstalledVoices() | Where-Object {
        $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'en'
    } | ForEach-Object { $_.VoiceInfo.Name })
    if ($req.list) {
        $writer.WriteLine((ConvertTo-Json -Compress -InputObject $voices))
    } else {
        if ($voices.Count -eq 0) { throw 'No desktop English voice.' }
        $name = if ($voices -contains $req.voice) { $req.voice } else { $voices[0] }
        $speech.SelectVoice($name)
        $speech.Rate = [int][Math]::Round(([double]$req.rate - 1) * 7)
        $speech.SetOutputToDefaultAudioDevice()
        $index = 0
        foreach ($phrase in $req.phrases) {
            $writer.WriteLine([string]$index)
            # Plain speech only. Do not interpret text as SSML.
            $speech.Speak([string]$phrase)
            $index++
        }
    }
} finally { $speech.Dispose() }
