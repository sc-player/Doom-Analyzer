<#
.SYNOPSIS
  Stage 1 triage: statically parse Doom .lmp demos (no playback).

.DESCRIPTION
  Reads each demo's header, counts tics up to the end marker (0x80), and
  parses the dsda-doom footer (PORTNAME / CMDLINE / FEATURES lumps).
  Tic count includes intermission time, so it is an UPPER bound on level time:
  a demo with fewer tics than the target time cannot be a finished run.

.EXAMPLE
  ./Get-DemoInfo.ps1 -Path ..\..\dsda-doom\build\Release\demos\strg\strg04 -Filter 'strg04m-*.lmp' |
    Sort-Object Tics -Descending | Select-Object -First 20 | Format-Table

.EXAMPLE
  ./Get-DemoInfo.ps1 -Path <folder> -Filter 'strg04m-*.lmp' -Csv ..\output\strg04m-triage.csv
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Path,
  [string] $Filter = '*.lmp',
  [string] $Csv
)

$ErrorActionPreference = 'Stop'
$TicRate = 35
$SkillNames = @('ITYTD', 'HNTR', 'HMP', 'UV', 'NM')

function Format-Tics([int] $t) {
  $s = $t / $TicRate
  '{0}:{1:00.00}' -f [math]::Floor($s / 60), ($s % 60)
}

function Read-Footer([byte[]] $d, [int] $start) {
  $info = @{ Port = ''; CmdLine = ''; Features = '' }
  if ($start + 12 -gt $d.Length) { return $info }
  if ([Text.Encoding]::ASCII.GetString($d, $start, 4) -ne 'PWAD') { return $info }
  $num = [BitConverter]::ToInt32($d, $start + 4)
  $dir = [BitConverter]::ToInt32($d, $start + 8)
  for ($i = 0; $i -lt $num; $i++) {
    $e = $start + $dir + 16 * $i
    if ($e + 16 -gt $d.Length) { break }
    $pos = [BitConverter]::ToInt32($d, $e)
    $size = [BitConverter]::ToInt32($d, $e + 4)
    $name = [Text.Encoding]::ASCII.GetString($d, $e + 8, 8).TrimEnd([char]0)
    if ($start + $pos + $size -gt $d.Length) { continue }
    $text = [Text.Encoding]::Latin1.GetString($d, $start + $pos, $size).Trim([char]0, "`n", ' ')
    switch ($name) {
      'PORTNAME' { $info.Port = $text }
      'CMDLINE'  { $info.CmdLine = $text }
      'FEATURES' { $info.Features = ($text -split "`n")[0] }
    }
  }
  $info
}

function Get-DemoInfo([IO.FileInfo] $file) {
  $d = [IO.File]::ReadAllBytes($file.FullName)
  $r = [ordered]@{
    File = $file.Name; Number = $null; Bytes = $d.Length; Recorded = $file.LastWriteTime
    Format = ''; Version = $d[0]; Skill = ''; Map = ''; Players = 0
    Tics = $null; Time = ''; Port = ''; CmdLine = ''; Features = ''; Error = ''
  }
  if ($file.BaseName -match '-(\d+)$') { $r.Number = [int]$Matches[1] }

  $v = $d[0]
  $ticSize = 4
  switch ($v) {
    { $_ -in 104..111 } {
      # vanilla 1.4-1.9: ver skill ep map dm respawn fast nomo consoleplayer players[4]
      $r.Format = if ($v -eq 111) { 'longtics' } else { 'vanilla' }
      if ($v -eq 111) { $ticSize = 5 }
      $skill = $d[1]; $ep = $d[2]; $map = $d[3]; $players = $d[9..12]; $hdr = 13
    }
    { $_ -in 200..203 } {
      # boom/mbf: ver sig[6] compat skill ep map dm consoleplayer options[64] players[32]
      $r.Format = 'boom/mbf'
      $skill = $d[8]; $ep = $d[9]; $map = $d[10]; $players = $d[77..80]; $hdr = 13 + 64 + 32
    }
    default {
      $r.Error = "unsupported demo version $v"
      return [pscustomobject]$r
    }
  }

  $r.Skill = if ($skill -lt $SkillNames.Count) { $SkillNames[$skill] } else { "$skill" }
  $r.Map = if ($ep -gt 1 -or $map -lt 1) { "E${ep}M$map" } else { 'MAP{0:00}' -f $map }
  $nplayers = @($players | Where-Object { $_ }).Count
  $r.Players = $nplayers
  $stride = $ticSize * [math]::Max(1, $nplayers)

  $p = $hdr
  while ($p -lt $d.Length -and $d[$p] -ne 0x80) { $p += $stride }
  if ($p -ge $d.Length) {
    $r.Error = 'no end marker (truncated?)'
    $p = $d.Length
  }
  $r.Tics = [int](($p - $hdr) / $stride)
  $r.Time = Format-Tics $r.Tics

  if ($p -lt $d.Length) {
    $f = Read-Footer $d ($p + 1)
    $r.Port = $f.Port; $r.CmdLine = $f.CmdLine; $r.Features = $f.Features
  }
  [pscustomobject]$r
}

$files = Get-ChildItem -LiteralPath $Path -Filter $Filter -File
$results = foreach ($f in $files) {
  try { Get-DemoInfo $f }
  catch { [pscustomobject]@{ File = $f.Name; Error = $_.Exception.Message } }
}

if ($Csv) {
  $dir = Split-Path -Parent $Csv
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
  $results | Export-Csv -NoTypeInformation -Path $Csv
  Write-Host "Wrote $($results.Count) rows to $Csv"
}
$results
