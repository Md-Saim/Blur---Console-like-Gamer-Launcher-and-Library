import { ipcMain, BrowserWindow, dialog, app } from 'electron';
import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import { EventEmitter } from 'events';
import { getConfig, setConfig } from './config';
import { enrichGamesMetadata } from './scraper';

let backendProcess: ChildProcess | null = null;
let dataBuffer = Buffer.alloc(0);
const backendEvents = new EventEmitter();
let isGameRunning = false;

export function setupIpcHandler(mainWindow: BrowserWindow) {
  const backendPath = path.join(
    __dirname,
    '../../../blur-backend/build/Release/BlurBackend.exe'
  );

  console.log('Spawning C++ backend at:', backendPath);
  
  backendProcess = spawn(backendPath);

  backendProcess.stdout?.on('data', (data: Buffer) => {
    dataBuffer = Buffer.concat([dataBuffer, data]);

    while (dataBuffer.length >= 4) {
      const messageLength = dataBuffer.readUInt32LE(0);
      
      if (dataBuffer.length >= 4 + messageLength) {
        const messageBuffer = dataBuffer.subarray(4, 4 + messageLength);
        const messageString = messageBuffer.toString('utf-8');
        
        try {
          const jsonMessage = JSON.parse(messageString);
          console.log('Received from C++:', jsonMessage);
          
          if (jsonMessage.action) {
            backendEvents.emit(`response:${jsonMessage.action}`, jsonMessage);
          }
          if (jsonMessage.event) {
            backendEvents.emit(`event:${jsonMessage.event}`, jsonMessage);
          }
          
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('backend-message', jsonMessage);
          }
        } catch (e) {
          console.error('Failed to parse JSON from C++:', messageString);
        }

        dataBuffer = dataBuffer.subarray(4 + messageLength);
      } else {
        break;
      }
    }
  });

  backendEvents.on('response:progress', (json: any) => {
    if (mainWindow) {
      mainWindow.webContents.send('scan-progress', json.message);
    }
  });

  backendProcess.stderr?.on('data', (data) => {
    console.error(`C++ Stderr: ${data.toString()}`);
  });

  backendProcess.on('close', (code) => {
    console.log(`C++ backend exited with code ${code}`);
    backendProcess = null;
  });

  ipcMain.handle('scan-games', async () => {
    if (!backendProcess) {
      throw new Error('Backend process not running');
    }

    return new Promise((resolve, reject) => {
      const command = JSON.stringify({ action: 'scan' });
      const lengthBuffer = Buffer.alloc(4);
      lengthBuffer.writeUInt32LE(Buffer.byteLength(command, 'utf8'), 0);
      const payload = Buffer.concat([lengthBuffer, Buffer.from(command, 'utf8')]);
      
      const timeoutId = setTimeout(() => {
        reject(new Error("Timeout waiting for C++ backend scan response"));
      }, 60000);

      backendEvents.once('response:scan', async (response: any) => {
        clearTimeout(timeoutId);
        try {
          const rawGames = [...(response.data?.steam || []), ...(response.data?.epic || [])];
          const enrichedGames = await enrichGamesMetadata(rawGames);
          // Overwrite the raw response with the enriched flat array
          resolve({ action: 'scan', data: { steam: enrichedGames, epic: [] } });
        } catch (err) {
          console.error('Failed to enrich games metadata:', err);
          resolve(response);
        }
      });

      backendProcess!.stdin?.write(payload);
    });
  });

  ipcMain.handle('browse-exe', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Game Executable',
      filters: [{ name: 'Executables', extensions: ['exe'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('force-close', () => {
    app.exit(0);
  });

  ipcMain.handle('minimize-window', () => {
    if (mainWindow) mainWindow.minimize();
  });

  ipcMain.handle('restore-window', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  const { shell } = require('electron');
  ipcMain.handle('open-url', async (_event, url: string) => {
    await shell.openExternal(url);
  });

  ipcMain.handle('toggle-fullscreen', async () => {
    if (mainWindow && !isGameRunning) {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      return { fullscreen: mainWindow.isFullScreen() };
    }
    return { fullscreen: false };
  });

  ipcMain.handle('launch-game', async (_event, gameId: string, platform: string) => {
    if (!backendProcess) {
      throw new Error('Backend process not running');
    }

    isGameRunning = true;

    const command = JSON.stringify({ action: 'launch', gameId, platform });
    const lengthBuffer = Buffer.alloc(4);
    lengthBuffer.writeUInt32LE(Buffer.byteLength(command, 'utf8'), 0);
    const payload = Buffer.concat([lengthBuffer, Buffer.from(command, 'utf8')]);
    
    backendProcess!.stdin?.write(payload);

    // Remove minimize logic. The launcher stays open in the background.
    if (mainWindow) {
      console.log('[Blur] Game launching — launcher staying in background...');
    }

    // Listen for game-closed
    backendEvents.once('event:game-closed', () => {
      console.log('[Blur] Game closed!');
      isGameRunning = false;
      
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.focus();
        
        // Notify renderer to show the F11 hint again
        mainWindow.webContents.send('backend-message', { event: 'restored' });
      }
    });

    return { status: 'launching' };
  });

  ipcMain.handle('get-config', async () => {
    return getConfig();
  });

  ipcMain.handle('set-config', async (_event, updates) => {
    return setConfig(updates);
  });
}
