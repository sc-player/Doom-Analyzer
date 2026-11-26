<#
.SYNOPSIS
  Stage 2: replay demos headless in dsda-doom and report whether each finished the level.

.DESCRIPTION
  Runs dsda-doom with -fastdemo -nodraw -nosound -levelstat -analysis in a private temp
  folder per demo. If levelstat.txt is written, the demo exited the level; its time is the
  real level time (intermission excluded). Never modifies the demo files.

  IWAD / PWADs are taken from the demo's dsda-doom footer (CMDLINE) and resolved against
  -WadDir, unless -Iwad / -Pwad are given explicitly.

.EXAMPLE
  ./Invoke-DemoPlayback.ps1 -Demo <path>\strg04m-00189.lmp

.EXAMPLE
  Import-Csv ..\output\strg04m-triage.csv | ? { [int]$_.Tics -ge 8400 } |
    % { Join-Path $demoDir $_.File } | ./Invoke-DemoPlayback.ps1 -Csv ..\output\strg04m-playback.csv
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory, ValueFromPipeline)] [string[]] $Demo,
  [string] $DsdaDir = 'C:\Users\phili\source\repos\dsda-doom\build\Release',
  [string] $WadDir,
  [string] $Iwad,
  [string[]] $Pwad,
  [string] $Csv,
  [int] $TimeoutSec = 120
)

begin {
  $ErrorActionPreference = 'Stop'
  if (-not $WadDir) { $WadDir = Join-Path $DsdaDir 'wads' }
  $exe = Join-Path $DsdaDir 'dsda-doom.exe'
  $workRoot = Join-Path ([IO.Path]::GetTempPath()) "doom-run-analyzer-$PID"
  New-Item -ItemType Directory -Force $workRoot | Out-Null
  $all = [Collections.Generic.List[object]]::new()

  function Resolve-Wad([string] $name) {
    if ([IO.Path]::IsPathRooted($name) -and (Test-Path $name)) { return $name }
    $leaf = Split-Path -Leaf $name
    foreach ($dir in $WadDir, $DsdaDir) {
      $hit = Get-ChildItem -LiteralPath $dir -File -ErrorAction SilentlyContinue |
        Where-Object Name -ieq $leaf | Select-Object -First 1
      if ($hit) { return $hit.FullName }
    }
    throw "WAD not found: $name"
  }

  # Pull -iwad / -file / -deh arguments out of the footer CMDLINE text.
  function Get-FooterWads([string] $path) {
    $d = [IO.File]::ReadAllBytes($path)
    $text = [Text.Encoding]::Latin1.GetString($d)
    $i = $text.LastIndexOf('-iwad')
    if ($i -lt 0) { return $null }
    $line = ($text.Substring($i) -split "`n")[0]
    $tokens = [regex]::Matches($line, '"([^"]*)"|(\S+)') | ForEach-Object {
      if ($_.Groups[1].Success) { $_.Groups[1].Value } else { $_.Groups[2].Value }
    }
    $res = @{ Iwad = $null; Files = @(); Deh = @() }
    $mode = ''
    foreach ($t in $tokens) {
      if ($t -match '^-') { $mode = $t; continue }
      switch ($mode) {
        '-iwad' { $res.Iwad = $t }
        '-file' { $res.Files += $t }
        '-deh'  { $res.Deh += $t }
      }
    }
    $res
  }
}

process {
  foreach ($path in $Demo) {
    $path = (Resolve-Path -LiteralPath $path).Path
    $name = Split-Path -Leaf $path
    $r = [ordered]@{
      File = $name; Finished = $false; Map = ''; Time = ''; TimeTics = $null
      Kills = ''; Items = ''; Secrets = ''; Category = ''; Message = ''
    }
    try {
      $iw = $Iwad; $pw = $Pwad; $deh = @()
      if (-not $iw) {
        $fw = Get-FooterWads $path
        if (-not $fw) { throw 'no footer CMDLINE; pass -Iwad/-Pwad' }
        $iw = $fw.Iwad; if (-not $pw) { $pw = $fw.Files }; $deh = $fw.Deh
      }
      $cmd = @('-iwad', (Resolve-Wad $iw))
      if ($pw) { $cmd += '-file'; $cmd += $pw | ForEach-Object { Resolve-Wad $_ } }
      if ($deh) { $cmd += '-deh'; $cmd += $deh | ForEach-Object { Resolve-Wad $_ } }
      $cmd += '-fastdemo', $path, '-nodraw', '-nosound', '-nomusic', '-levelstat', '-analysis'

      $work = Join-Path $workRoot ([guid]::NewGuid())
      New-Item -ItemType Directory -Force $work | Out-Null
      $quoted = $cmd | ForEach-Object { '"' + $_ + '"' }
      $p = Start-Process -FilePath $exe -ArgumentList $quoted -WorkingDirectory $work `
        -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $work 'stdout.txt') `
        -RedirectStandardError (Join-Path $work 'stderr.txt')
      if (-not $p.WaitForExit($TimeoutSec * 1000)) { $p.Kill(); throw "timeout after ${TimeoutSec}s" }

      $ls = Join-Path $work 'levelstat.txt'
      if (Test-Path $ls) {
        $line = (Get-Content $ls | Where-Object { $_.Trim() } | Select-Object -Last 1)
        if ($line -match '^(\S+) - +(\d+):(\d+\.\d+) .*K: *(\d+/\d+).*I: *(\d+/\d+).*S: *(\d+/\d+)') {
          $r.Finished = $true; $r.Map = $Matches[1]
          $r.TimeTics = [int][math]::Round(([int]$Matches[2] * 60 + [double]$Matches[3]) * 35)
          $r.Time = '{0}:{1}' -f $Matches[2], $Matches[3]
          $r.Kills = $Matches[4]; $r.Items = $Matches[5]; $r.Secrets = $Matches[6]
        } else { $r.Message = "unparsed levelstat: $line" }
      }
      $an = Join-Path $work 'analysis.txt'
      if (Test-Path $an) {
        $cat = Select-String -Path $an -Pattern '^category (.*)' | Select-Object -First 1
        if ($cat) { $r.Category = $cat.Matches[0].Groups[1].Value }
      }
      $err = (Get-Content (Join-Path $work 'stderr.txt') -ErrorAction SilentlyContinue) -join ' '
      if ($p.ExitCode -ne 0 -and -not $r.Message) { $r.Message = "exit $($p.ExitCode): $err" }
      Remove-Item -Recurse -Force $work
    } catch {
      $r.Message = $_.Exception.Message
    }
    $o = [pscustomobject]$r
    $all.Add($o)
    $o
  }
}

end {
  Remove-Item -Recurse -Force $workRoot -ErrorAction SilentlyContinue
  if ($Csv) {
    $dir = Split-Path -Parent $Csv
    if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
    $all | Export-Csv -NoTypeInformation -Path $Csv
    Write-Host "Wrote $($all.Count) rows to $Csv"
  }
}
