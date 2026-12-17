@echo off
rem Mendeley TR Yama kurulumu - yonetici izni ister (Program Files'a yazmak icin)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"%~dp0scripts\kur.ps1\"'"
