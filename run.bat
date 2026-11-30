@echo off
cd /d "%~dp0"
echo Restaurant POS start ho raha hai...
echo.
echo Jab "Local: http://localhost:5173/" dikhe, to Ctrl+Click karo us link par
echo (Ya browser mein khud localhost:5173 likh dein)
echo.
echo IS WINDOW KO BAND MAT KARNA jab tak app use kar rahe hain
echo.
npm run dev
pause
