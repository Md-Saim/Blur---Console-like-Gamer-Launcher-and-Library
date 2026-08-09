import { useState, useEffect, useRef, useCallback } from 'react';
import gsap from 'gsap';
import Onboarding from './components/Onboarding';
import './App.css';

import entranceSound from '../../assets/entrance.mp3';
import swooshSound from '../../assets/swoosh.mp3';

// Client-side color extraction guarantees SteamCDN images get processed regardless of OS/Node issues
const extractAverageColor = (url: string): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve('#8b5cf6');
      
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      ctx.drawImage(img, 0, 0);
      
      try {
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < data.length; i += 40) { // Sample every 10th pixel for speed
          r += data[i]; g += data[i + 1]; b += data[i + 2];
          count++;
        }
        if (count > 0) {
          resolve(`rgb(${Math.floor(r / count)}, ${Math.floor(g / count)}, ${Math.floor(b / count)})`);
        } else resolve('#8b5cf6');
      } catch (e) { resolve('#8b5cf6'); }
    };
    img.onerror = () => resolve('#8b5cf6');
    img.src = url;
  });
};

function BlurApp() {
  const [games, setGames] = useState<any[]>([]);
  const [status, setStatus] = useState<string>('Initializing...');
  const [showOnboarding, setShowOnboarding] = useState<boolean | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [launchingGame, setLaunchingGame] = useState<any | null>(null);
  const [showHint, setShowHint] = useState<boolean>(true);
  const [controllerConnected, setControllerConnected] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [selectedSettingIndex, setSelectedSettingIndex] = useState<number>(0);
  const [settingsView, setSettingsView] = useState<'main' | 'sound'>('main');
  const [disableNavSound, setDisableNavSound] = useState<boolean>(false);
  const [disableStartupSound, setDisableStartupSound] = useState<boolean>(false);
  const audioConfig = useRef({ disableNavSound: false, disableStartupSound: false });

  // Audio Pool for overlapping sounds without drops
  const hoverPool = useRef<HTMLAudioElement[]>([]);
  if (hoverPool.current.length === 0) {
    hoverPool.current = Array.from({ length: 5 }).map(() => {
      const a = new Audio(swooshSound);
      a.volume = 0.4;
      return a;
    });
  }
  const hoverPoolIndex = useRef(0);
  
  const launchLockTime = useRef<number>(0);

  const bgRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const launchTextRef = useRef<HTMLHeadingElement>(null);
  const launchLineRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const hintRef = useRef<HTMLDivElement>(null);

  // Fetch games on mount (only after onboarding is verified)
  useEffect(() => {
    const fetchGames = async (silent = false) => {
      if (!silent) setStatus('Scanning Drives...');
      try {
        const result = await window.electron.ipcRenderer.invoke('scan-games');
        const gamesList = [...(result.data?.steam || []), ...(result.data?.epic || [])];
        setGames(gamesList);
        window.electron.ipcRenderer.invoke('set-config', { cachedGames: gamesList });
        if (!silent) setStatus('Ready');
      } catch (error) {
        console.error(error);
        if (!silent) setStatus('Error scanning');
      }
    };

    const initApp = async () => {
      try {
        const config = await window.electron.ipcRenderer.invoke('get-config');
        setDisableNavSound(!!config.disableNavSound);
        setDisableStartupSound(!!config.disableStartupSound);
        audioConfig.current = { disableNavSound: !!config.disableNavSound, disableStartupSound: !!config.disableStartupSound };
        
        if (!config.hasCompletedSetup) {
          setShowOnboarding(true);
        } else {
          setShowOnboarding(false);
          if (config.cachedGames && config.cachedGames.length > 0) {
            setGames(config.cachedGames);
            setStatus('Ready');
            fetchGames(true); // silent background scan for new games
          } else {
            await fetchGames(false); // first time blocking scan
          }
        }
      } catch (err) {
        console.error('Config error', err);
        setShowOnboarding(false);
        await fetchGames(false);
      }
    };
    
    initApp();

    // Listen for restored/fullscreen-toggled events
    const removeListener = window.electron.ipcRenderer.on('backend-message', (msg: any) => {
      if (msg && (msg.event === 'restored' || msg.event === 'fullscreen-toggled')) {
        setShowHint(true);
      }
    });
    
    // Listen for real-time progress events from the all-drive scanner
    window.electron.ipcRenderer.onScanProgress((progressMsg: string) => {
      setStatus(progressMsg);
    });

    return () => { if (removeListener) removeListener(); };
  }, []);

  // Detect controller connection
  useEffect(() => {
    const onConnect = () => {
      setControllerConnected(true);
      setShowHint(true);
    };
    const onDisconnect = () => {
      const gps = navigator.getGamepads();
      const anyConnected = Array.from(gps).some(g => g !== null);
      setControllerConnected(anyConnected);
      setShowHint(true);
    };
    // Check if already connected
    const gps = navigator.getGamepads();
    if (Array.from(gps).some(g => g !== null)) setControllerConnected(true);

    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('gamepaddisconnected', onDisconnect);
    return () => {
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
    };
  }, []);

  // Auto-fade hint after 4 seconds whenever it appears
  useEffect(() => {
    if (showHint && hintRef.current) {
      gsap.set(hintRef.current, { opacity: 0.7 });
      gsap.to(hintRef.current, { opacity: 0, delay: 4, duration: 1, onComplete: () => setShowHint(false) });
    }
  }, [showHint]);

  // UI Sound Effects (Audio Pool for High Quality & Stability)
  const playUISound = useCallback((type: 'hover' | 'launch' | 'entrance') => {
    try {
      if (type === 'hover') {
        if (audioConfig.current.disableNavSound) return;
        const a = hoverPool.current[hoverPoolIndex.current];
        a.currentTime = 0;
        a.play().catch(e => console.log('Audio play failed:', e));
        hoverPoolIndex.current = (hoverPoolIndex.current + 1) % hoverPool.current.length;
      } else if (type === 'launch') {
        const audio = new Audio(swooshSound);
        audio.play().catch(e => console.log('Audio play failed:', e));
      } else if (type === 'entrance') {
        if (audioConfig.current.disableStartupSound) return;
        const audio = new Audio(entranceSound);
        audio.play().catch(e => console.log('Audio play failed:', e));
      }
    } catch(e) {}
  }, []);

  const handleLaunch = useCallback(async (game: any) => {
    if (launchingGame || showSettings) return;
    playUISound('launch');
    setLaunchingGame(game);
    launchLockTime.current = Date.now();

    const tl = gsap.timeline();
    tl.to(overlayRef.current, { display: 'flex', opacity: 1, duration: 0.3 })
      .fromTo(launchTextRef.current, { scale: 0.8, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.4, ease: 'back.out(1.7)' })
      .fromTo(launchLineRef.current, { width: 0 }, { width: '300px', duration: 0.8, ease: 'power1.inOut' });

    tl.eventCallback('onComplete', async () => {
      try {
        await window.electron.ipcRenderer.invoke('minimize-window');
        await window.electron.ipcRenderer.invoke('launch-game', game.id, game.platform);
        // Do NOT reset launchingGame here! 
        // The window-focused IPC listener will reset it when the game closes and Blur regains focus.
      } catch (e) {
        console.error('Launch failed', e);
        gsap.set(overlayRef.current, { display: 'none', opacity: 0 });
        setLaunchingGame(null);
      }
    });
  }, [launchingGame, playUISound, showSettings]);

  // Trigger Entrance Animation function (for reuse)
  const hasBooted = useRef(false);
  const triggerEntrance = useCallback(() => {
    if (games.length === 0 || hasBooted.current) return;
    hasBooted.current = true;
    gsap.set('.main-content', { perspective: 800, y: '50vh', opacity: 0, rotationX: 45, scale: 0.8 });
    gsap.set('.glow-container', { opacity: 0 });
    
    cardRefs.current.forEach(card => {
      if (card) gsap.set(card, { opacity: 0, y: 150, rotationY: 30 });
    });

    setTimeout(() => {
      playUISound('entrance');
      gsap.to('.main-content', { y: 0, opacity: 1, rotationX: 0, scale: 1, duration: 1.5, ease: 'back.out(1.2)' });
      gsap.to('.glow-container', { opacity: 1, duration: 2, delay: 0.5 });

      cardRefs.current.forEach((card, i) => {
        if (!card) return;
        gsap.to(card, { opacity: i === 0 ? 1 : 0.5, y: 0, rotationY: 0, delay: 0.3 + i * 0.08, duration: 1, ease: 'power4.out' });
      });
    }, 100);
  }, [games.length, playUISound]);

  // Bulletproof unlock mechanism: Only unlock when the OS gives the window focus back AND it's been at least 5 seconds since launch
  useEffect(() => {
    window.electron.ipcRenderer.onWindowFocus(() => {
      if (launchingGame) {
        if (Date.now() - launchLockTime.current > 5000) {
          setLaunchingGame(null);
          gsap.set('.launch-overlay', { display: 'none', opacity: 0 });
          window.electron.ipcRenderer.invoke('restore-window');
        }
      }
    });
  }, [launchingGame]);

  const gamepadStateRef = useRef({ buttons: [] as boolean[], axes: [] as number[], lastMoveTime: 0 });

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Aggressively ignore inputs if the launcher is in the background or locked
      if (!document.hasFocus() || launchingGame || games.length === 0 || showSettings) return;

      if (e.key === 'ArrowRight') {
        setSelectedIndex(prev => (prev + 1) % games.length);
        playUISound('hover');
      } else if (e.key === 'ArrowLeft') {
        setSelectedIndex(prev => (prev - 1 + games.length) % games.length);
        playUISound('hover');
      } else if (e.key === 'Enter') {
        setSelectedIndex(prev => {
          handleLaunch(games[prev]);
          return prev;
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [games, launchingGame, handleLaunch, playUISound]);

  // Controller / Gamepad support
  useEffect(() => {
    if (games.length === 0) return;
    let animFrameId: number;
    const DEADZONE = 0.5;

    const pollGamepad = () => {
      const gamepads = navigator.getGamepads();
      const gp = gamepads[0];

      if (gp && !launchingGame && document.hasFocus()) {
        const buttons = Array.from(gp.buttons).map(b => b.pressed);
        const axes = Array.from(gp.axes);
        const prev = gamepadStateRef.current;
        const now = Date.now();

        // Connect hint
        if (buttons.some(b => b) && !controllerConnected) {
          setControllerConnected(true);
          setShowHint(true);
        }

        // Box/X button (Button 2) toggles Settings
        if (buttons[2] && !prev.buttons[2]) {
          setShowSettings(s => !s);
        }

        if (showSettings) {
          // Settings Menu Navigation
          if (now - prev.lastMoveTime > 200) {
            if (axes[1] > DEADZONE || (buttons[13] && !prev.buttons[13])) { // Down
              setSelectedSettingIndex(p => (p + 1) % 2);
              gamepadStateRef.current.lastMoveTime = now;
            } else if (axes[1] < -DEADZONE || (buttons[12] && !prev.buttons[12])) { // Up
              setSelectedSettingIndex(p => (p - 1 + 2) % 2);
              gamepadStateRef.current.lastMoveTime = now;
            }
          }
          
          if (buttons[0] && !prev.buttons[0]) { // A button
            if (selectedSettingIndex === 0) handleAddCustomGame();
            else if (selectedSettingIndex === 1) window.electron.ipcRenderer.invoke('force-close');
          }
          if (buttons[1] && !prev.buttons[1]) { // B button closes settings
            setShowSettings(false);
          }
        } else {
          // Library Navigation
          const goRight = (buttons[15] && !prev.buttons[15]) || 
                          (axes[0] > DEADZONE && (prev.axes[0] || 0) <= DEADZONE) ||
                          (axes[0] > DEADZONE && now - prev.lastMoveTime > 300);

          const goLeft = (buttons[14] && !prev.buttons[14]) ||
                         (axes[0] < -DEADZONE && (prev.axes[0] || 0) >= -DEADZONE) ||
                         (axes[0] < -DEADZONE && now - prev.lastMoveTime > 300);

          if (goRight) {
            setSelectedIndex(p => (p + 1) % games.length);
            playUISound('hover');
            prev.lastMoveTime = now;
          }
          if (goLeft) {
            setSelectedIndex(p => (p - 1 + games.length) % games.length);
            playUISound('hover');
            prev.lastMoveTime = now;
          }
          
          if (buttons[0] && !prev.buttons[0]) { // A button
            setSelectedIndex(p => {
              handleLaunch(games[p]);
              return p;
            });
          }
          if (buttons[1] && !prev.buttons[1]) { // B button toggles fullscreen
            window.electron.ipcRenderer.invoke('toggle-fullscreen');
          }
        }

        prev.buttons = buttons;
        prev.axes = axes;
      }

      animFrameId = requestAnimationFrame(pollGamepad);
    };

    animFrameId = requestAnimationFrame(pollGamepad);
    return () => cancelAnimationFrame(animFrameId);
  }, [games, launchingGame, handleLaunch, controllerConnected]);

  // GSAP: Animate cards on selection change
  useEffect(() => {
    if (games.length === 0) return;
    const selected = games[selectedIndex];
    if (!selected) return;

    // Fast, reliable client-side color extraction
    extractAverageColor(selected.meta.coverUrl).then((color) => {
      document.documentElement.style.setProperty('--accent-color', color);
    });

    if (bgRef.current) {
      gsap.to(bgRef.current, {
        opacity: 0,
        duration: 0.3,
        onComplete: () => {
          if (bgRef.current) {
            bgRef.current.style.backgroundImage = `url(${selected.meta.backgroundUrl})`;
            gsap.to(bgRef.current, { opacity: 1, duration: 0.5, ease: 'power2.out' });
          }
        }
      });
    }

    // Infinite Circular Carousel Animation
    cardRefs.current.forEach((card, i) => {
      if (!card) return;
      const isSelected = i === selectedIndex;
      
      // Calculate wrapped distance from selected index
      let dist = i - selectedIndex;
      const half = games.length / 2;
      if (dist > half) dist -= games.length;
      if (dist < -half) dist += games.length;

      // Card width is 160, gap is 25 => step is 185
      let xOffset = dist * 185;
      if (dist < 0) xOffset -= 30; // Push left cards a bit more left to make room for center card
      if (dist > 0) xOffset += 30; // Push right cards a bit more right

      // Check if it wrapped around to prevent flying across the screen
      const lastX = parseFloat((card as any).dataset.lastX || '0');
      if (Math.abs(lastX - xOffset) > games.length * 185 * 0.5) {
        gsap.set(card, { x: xOffset, opacity: 0 }); // Snap instantly invisibly
      }

      (card as any).dataset.lastX = xOffset.toString();

      // Calculate dynamic scale for cover-flow depth effect
      const absDist = Math.abs(dist);
      const targetScale = isSelected ? 1 : Math.max(0.65, 1 - absDist * 0.12);

      gsap.to(card, {
        x: xOffset,
        scale: targetScale,
        width: isSelected ? 220 : 160,
        height: isSelected ? 330 : 240,
        opacity: isSelected ? 1 : Math.max(0, 0.7 - absDist * 0.2),
        filter: isSelected ? 'brightness(1)' : 'brightness(0.5)',
        duration: 0.5,
        ease: 'power3.out',
        zIndex: 100 - absDist
      });
    });
  }, [selectedIndex, games]);

  // Initial entrance animation
  useEffect(() => {
    if (games.length > 0 && status === 'Ready') {
      triggerEntrance();
    }
  }, [games.length, status, triggerEntrance]);

  const handleAddCustomGame = async () => {
    const exePath = await window.electron.ipcRenderer.invoke('browse-exe');
    if (exePath) {
      setStatus('Adding Game...');
      try {
        const result = await window.electron.ipcRenderer.invoke('scan-games'); // A new scan will pick it up
        // Wait, custom path won't be picked up unless we add it manually, or the scanner scans ALL drives!
        // The scanner already scans all drives, but maybe we just add it to config manually
        const newGame = {
          id: exePath,
          title: exePath.split('\\').pop()?.replace('.exe', '') || 'Custom Game',
          platform: 'CUSTOM',
          meta: { 
            coverUrl: '', 
            heroUrl: '', 
            themeColor: '#8b5cf6',
            categories: ['Custom'],
            developer: 'Local Application',
            releaseDate: new Date().getFullYear().toString()
          }
        };
        const config = await window.electron.ipcRenderer.invoke('get-config');
        const updatedGames = [...(config.cachedGames || []), newGame];
        setGames(updatedGames);
        await window.electron.ipcRenderer.invoke('set-config', { cachedGames: updatedGames });
        setStatus('Ready');
      } catch(e) {
        console.error(e);
        setStatus('Ready');
      }
    }
  };

  const handleOnboardingComplete = async (apiKey: string) => {
    await window.electron.ipcRenderer.invoke('set-config', {
      hasCompletedSetup: true,
      steamGridDbKey: apiKey
    });
    setShowOnboarding(false);
    setStatus('Scanning Drives...');
    try {
      const result = await window.electron.ipcRenderer.invoke('scan-games');
      const gamesList = [...(result.data?.steam || []), ...(result.data?.epic || [])];
      setGames(gamesList);
      await window.electron.ipcRenderer.invoke('set-config', { cachedGames: gamesList });
      setStatus('Ready');
    } catch (error) {
      console.error(error);
      setStatus('Error scanning');
    }
  };

  const selectedGame = games[selectedIndex];

  if (showOnboarding === null) return null;
  if (showOnboarding) return <Onboarding onComplete={handleOnboardingComplete} />;

  return (
    <>
      {/* Settings Button */}
      <div style={{ position: 'absolute', top: 30, left: 40, zIndex: 101, WebkitAppRegion: 'no-drag' as any }}>
        <button 
          onClick={() => { setShowSettings(!showSettings); setSettingsView('main'); }}
          style={{ 
            background: 'transparent', 
            border: 'none', 
            color: '#fff', 
            fontSize: '12px', 
            fontWeight: '600',
            letterSpacing: '3px',
            textTransform: 'uppercase',
            padding: '8px 16px',
            cursor: 'pointer', 
            opacity: 0.6,
            transition: 'all 0.2s ease'
          }}
          onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.color = '#a78bfa'; }}
          onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.6'; e.currentTarget.style.color = '#fff'; }}
        >
          SETTINGS
        </button>
      </div>

      {/* Settings Overlay */}
      {showSettings && (
        <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.7)', zIndex: 99, display: 'flex', flexDirection: 'column', padding: '100px 50px', color: '#fff', backdropFilter: 'blur(25px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: '50px' }}>
            <button 
              onClick={() => { setShowSettings(false); setSettingsView('main'); }}
              onMouseEnter={(e) => { e.currentTarget.style.color = '#c4b5fd'; }}
              onMouseLeave={(e) => e.currentTarget.style.color = '#fff'}
              style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: '24px', cursor: 'pointer', marginRight: '30px', transition: 'all 0.2s ease', WebkitAppRegion: 'no-drag' as any }}
            >
              ← Back
            </button>
            <h1 style={{ fontSize: '48px', margin: 0, color: '#fff', fontWeight: 800 }}>SETTINGS</h1>
          </div>
          
          <p style={{ color: '#aaa', marginBottom: '50px' }}>Use Controller <kbd style={{ background: '#333', padding: '2px 8px', borderRadius: '4px' }}>X / Box</kbd> to toggle, <kbd style={{ background: '#333', padding: '2px 8px', borderRadius: '4px' }}>A</kbd> to select, <kbd style={{ background: '#333', padding: '2px 8px', borderRadius: '4px' }}>O / B</kbd> to close.</p>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '600px' }}>
            {settingsView === 'main' ? (
              <>
                <button 
                  onClick={() => { handleAddCustomGame(); }}
                  onMouseEnter={() => { setSelectedSettingIndex(0); }}
                  style={{ 
                    padding: '20px', 
                    background: selectedSettingIndex === 0 ? 'linear-gradient(90deg, rgba(139,92,246,0.6) 0%, rgba(109,40,217,0.6) 100%)' : 'rgba(255,255,255,0.05)', 
                    border: selectedSettingIndex === 0 ? '2px solid #a78bfa' : '1px solid rgba(255,255,255,0.1)', 
                    color: '#fff', 
                    fontSize: '20px', 
                    borderRadius: '12px', 
                    cursor: 'pointer', 
                    textAlign: 'left',
                    transition: 'all 0.2s ease',
                    pointerEvents: 'auto',
                    WebkitAppRegion: 'no-drag' as any
                  }}>
                  Add Custom Game
                  <div style={{ fontSize: '14px', opacity: 0.8, marginTop: '8px', fontWeight: 'normal' }}>Didn't find your game? Browse for the .exe and manually add it to your library permanently.</div>
                </button>
                
                <button 
                  onClick={() => { setSettingsView('sound'); setSelectedSettingIndex(0); }}
                  onMouseEnter={() => { setSelectedSettingIndex(1); }}
                  style={{ 
                    padding: '20px', 
                    background: selectedSettingIndex === 1 ? 'linear-gradient(90deg, rgba(139,92,246,0.6) 0%, rgba(109,40,217,0.6) 100%)' : 'rgba(255,255,255,0.05)', 
                    border: selectedSettingIndex === 1 ? '2px solid #a78bfa' : '1px solid rgba(255,255,255,0.1)', 
                    color: '#fff', 
                    fontSize: '20px', 
                    borderRadius: '12px', 
                    cursor: 'pointer', 
                    textAlign: 'left',
                    transition: 'all 0.2s ease',
                    pointerEvents: 'auto',
                    WebkitAppRegion: 'no-drag' as any
                  }}>
                  Sound Settings
                  <div style={{ fontSize: '14px', opacity: 0.8, marginTop: '8px', fontWeight: 'normal' }}>Manage UI navigation and startup sound effects.</div>
                </button>
                
                <div style={{ padding: '20px', background: 'rgba(255,255,255,0.05)', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.1)' }}>
                  <h3 style={{ margin: 0, color: '#aaa', fontSize: '14px', textTransform: 'uppercase', letterSpacing: '1px' }}>About Launcher</h3>
                  <p style={{ margin: '10px 0 0 0', fontSize: '16px', lineHeight: '1.5', color: '#ccc' }}>Blur Launcher is an ultra-premium, console-like game aggregator that unifies your Steam, Epic Games, and standalone libraries into one seamless 3D cinematic experience.</p>
                </div>

                <div style={{ padding: '20px', background: 'rgba(255,255,255,0.05)', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.1)' }}>
                  <h3 style={{ margin: 0, color: '#aaa', fontSize: '14px', textTransform: 'uppercase', letterSpacing: '1px' }}>About the Dev</h3>
                  <p style={{ margin: '10px 0 0 0', fontWeight: 'bold', fontSize: '18px', color: '#8b5cf6' }}>
                    GITHUB : <a href="#" onClick={(e) => { e.preventDefault(); window.electron.ipcRenderer.invoke('open-url', 'https://github.com/Md-Saim'); }} style={{ color: '#a78bfa', textDecoration: 'none', WebkitAppRegion: 'no-drag' as any }}>github.com/Md-Saim</a>
                  </p>
                </div>

                <button 
                  onClick={() => { window.electron.ipcRenderer.invoke('force-close'); }}
                  onMouseEnter={() => { setSelectedSettingIndex(2); }}
                  style={{ 
                    padding: '20px', 
                    background: selectedSettingIndex === 2 ? 'linear-gradient(90deg, rgba(239,68,68,0.6) 0%, rgba(185,28,28,0.6) 100%)' : 'rgba(255,255,255,0.05)', 
                    border: selectedSettingIndex === 2 ? '2px solid #f87171' : '1px solid rgba(255,255,255,0.1)', 
                    color: '#fff', 
                    fontSize: '20px', 
                    borderRadius: '12px', 
                    cursor: 'pointer', 
                    textAlign: 'left', 
                    marginTop: '10px',
                    transition: 'all 0.2s ease',
                    pointerEvents: 'auto',
                    WebkitAppRegion: 'no-drag' as any
                  }}>
                  Force Close Launcher
                </button>
              </>
            ) : (
              <>
                <button 
                  onClick={() => { setSettingsView('main'); setSelectedSettingIndex(1); }}
                  onMouseEnter={() => { setSelectedSettingIndex(0); }}
                  style={{ 
                    padding: '15px', 
                    background: selectedSettingIndex === 0 ? 'linear-gradient(90deg, rgba(139,92,246,0.6) 0%, rgba(109,40,217,0.6) 100%)' : 'rgba(255,255,255,0.05)', 
                    border: selectedSettingIndex === 0 ? '2px solid #a78bfa' : '1px solid rgba(255,255,255,0.1)', 
                    color: '#fff', 
                    fontSize: '18px', 
                    borderRadius: '12px', 
                    cursor: 'pointer', 
                    textAlign: 'left',
                    transition: 'all 0.2s ease',
                    pointerEvents: 'auto',
                    WebkitAppRegion: 'no-drag' as any,
                    marginBottom: '20px'
                  }}>
                  ← Back to Main Settings
                </button>

                <div 
                  onClick={async () => {
                    const newVal = !disableNavSound;
                    setDisableNavSound(newVal);
                    audioConfig.current.disableNavSound = newVal;
                    await window.electron.ipcRenderer.invoke('set-config', { disableNavSound: newVal });
                  }}
                  onMouseEnter={() => { setSelectedSettingIndex(1); }}
                  style={{ 
                    padding: '20px', 
                    background: 'rgba(255,255,255,0.05)', 
                    border: selectedSettingIndex === 1 ? '2px solid #a78bfa' : '1px solid rgba(255,255,255,0.1)', 
                    color: '#fff', 
                    borderRadius: '12px', 
                    cursor: 'pointer', 
                    transition: 'all 0.2s ease',
                    pointerEvents: 'auto',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    WebkitAppRegion: 'no-drag' as any
                  }}>
                  <div>
                    <div style={{ fontSize: '20px' }}>Disable Navigation Sound</div>
                    <div style={{ fontSize: '14px', color: '#aaa', marginTop: '5px' }}>Mutes the swoosh sound when browsing games</div>
                  </div>
                  <div style={{ 
                    width: '50px', height: '26px', background: disableNavSound ? '#a78bfa' : 'rgba(255,255,255,0.1)', 
                    borderRadius: '13px', position: 'relative', transition: 'background 0.3s' 
                  }}>
                    <div style={{ 
                      width: '22px', height: '22px', background: '#fff', borderRadius: '50%', 
                      position: 'absolute', top: '2px', left: disableNavSound ? '26px' : '2px', transition: 'left 0.3s',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                    }} />
                  </div>
                </div>

                <div 
                  onClick={async () => {
                    const newVal = !disableStartupSound;
                    setDisableStartupSound(newVal);
                    audioConfig.current.disableStartupSound = newVal;
                    await window.electron.ipcRenderer.invoke('set-config', { disableStartupSound: newVal });
                  }}
                  onMouseEnter={() => { setSelectedSettingIndex(2); }}
                  style={{ 
                    padding: '20px', 
                    background: 'rgba(255,255,255,0.05)', 
                    border: selectedSettingIndex === 2 ? '2px solid #a78bfa' : '1px solid rgba(255,255,255,0.1)', 
                    color: '#fff', 
                    borderRadius: '12px', 
                    cursor: 'pointer', 
                    transition: 'all 0.2s ease',
                    pointerEvents: 'auto',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    WebkitAppRegion: 'no-drag' as any
                  }}>
                  <div>
                    <div style={{ fontSize: '20px' }}>Disable Startup Sound</div>
                    <div style={{ fontSize: '14px', color: '#aaa', marginTop: '5px' }}>Mutes the heavy cinematic boom on launch</div>
                  </div>
                  <div style={{ 
                    width: '50px', height: '26px', background: disableStartupSound ? '#a78bfa' : 'rgba(255,255,255,0.1)', 
                    borderRadius: '13px', position: 'relative', transition: 'background 0.3s' 
                  }}>
                    <div style={{ 
                      width: '22px', height: '22px', background: '#fff', borderRadius: '50%', 
                      position: 'absolute', top: '2px', left: disableStartupSound ? '26px' : '2px', transition: 'left 0.3s',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                    }} />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div ref={bgRef} className="background-layer" />
      <div className="background-vignette" />

      <div className="glow-container">
        <div className="smoke-layer" />
        <div className="particles-layer">
          {[...Array(9)].map((_, i) => (
            <div key={i} className={`particle p-${i + 1}`} />
          ))}
        </div>
      </div>

      <div className="top-bar">
        <div />
        {showHint && (
          <div className="f11-hint ctrl-hint-container" ref={hintRef}>
            <span>F11 — Toggle Fullscreen</span>
            {controllerConnected && (
              <>
                <span><span className="ctrl-btn b-btn">B</span> Toggle</span>
                <span><span className="ctrl-btn dpad">◀▶</span> Navigate</span>
                <span><span className="ctrl-btn a-btn">A</span> Play</span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="main-content">
        {status !== 'Ready' && (
          <h3 style={{ opacity: 0.5, marginTop: '20vh' }}>{status}</h3>
        )}

        {status === 'Ready' && (
          <>
            {/* Carousel */}
            <div className="carousel-wrapper">
              <div className="carousel-container">
                {games.map((game, i) => {
                  const isSelected = i === selectedIndex;
                  return (
                    <div
                      key={game.id}
                      ref={el => { cardRefs.current[i] = el; }}
                      className={`game-card ${isSelected ? 'selected' : ''}`}
                      style={{ backgroundImage: `url(${game.meta.coverUrl})` }}
                      onClick={() => setSelectedIndex(i)}
                    >
                      <div className="card-content">
                        <div className="game-title">{game.title}</div>
                        <button
                          className="play-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleLaunch(game);
                          }}
                        >
                          ▶ PLAY
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Game Info + Categories */}
            {selectedGame && (
              <div className="game-info">
                <h1>{selectedGame.title}</h1>
                <span className="platform-badge">{selectedGame.platform}</span>

                <div className="categories">
                  {selectedGame.meta.categories.map((cat: string) => (
                    <span key={cat} className="category-tag">{cat}</span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Launch Overlay */}
      <div ref={overlayRef} className="launch-overlay" style={{ display: 'none', opacity: 0 }}>
        <h1 ref={launchTextRef} style={{ color: '#8b5cf6', textAlign: 'center' }}>
          Launching {launchingGame?.title}...
        </h1>
        <div ref={launchLineRef} style={{ height: '3px', background: '#8b5cf6', marginTop: '20px' }} />
      </div>
    </>
  );
}

export default function App() {
  return <BlurApp />;
}
