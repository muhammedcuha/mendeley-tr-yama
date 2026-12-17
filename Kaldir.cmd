@echo off
rem Mendeley TR Yama kaldirma - yonetici izni ister
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"%~dp0scripts\kaldir.ps1\"'"
