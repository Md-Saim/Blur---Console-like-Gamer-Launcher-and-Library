import https from 'https';
import { getConfig } from './config';

const PIXABAY_KEY = '57078080-968d2edf33433cc44a2a258ff';

function fetchUrl(url: string, headers: any = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    https.get(url, { headers }, (res) => {
      let data = '';
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
        res.resume();
        return reject(new Error(`Status Code: ${res.statusCode}`));
      }
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', err => reject(err));
  });
}

// Check if a URL returns an image (just a quick HEAD request)
function checkImageExists(url: string): Promise<boolean> {
  return new Promise(resolve => {
    https.request(url, { method: 'HEAD' }, res => {
      resolve(res.statusCode === 200);
    }).on('error', () => resolve(false)).end();
  });
}

async function getSteamGridDbAssets(gameName: string, apiKey: string) {
  try {
    // 1. Search for game
    const searchRes = await fetchUrl(`https://www.steamgriddb.com/api/v2/search/autocomplete/${encodeURIComponent(gameName)}`, {
      Authorization: `Bearer ${apiKey}`
    });
    if (!searchRes.data || searchRes.data.length === 0) return null;
    
    const gameId = searchRes.data[0].id;

    // 2. Get Grid (Cover)
    const gridRes = await fetchUrl(`https://www.steamgriddb.com/api/v2/grids/game/${gameId}`, {
      Authorization: `Bearer ${apiKey}`
    });
    
    // 3. Get Hero (Background)
    const heroRes = await fetchUrl(`https://www.steamgriddb.com/api/v2/heroes/game/${gameId}`, {
      Authorization: `Bearer ${apiKey}`
    });

    const coverUrl = gridRes.data?.[0]?.url || null;
    const heroUrl = heroRes.data?.[0]?.url || null;

    if (coverUrl || heroUrl) {
      return { coverUrl, heroUrl };
    }
  } catch (err) {
    console.error('SteamGridDB error:', err);
  }
  return null;
}

async function getSteamStoreAsset(gameName: string) {
  try {
    const res = await fetchUrl(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(gameName)}&l=english&cc=US`);
    if (res.items && res.items.length > 0) {
      const appId = res.items[0].id;
      const steamCover = `https://steamcdn-a.akamaihd.net/steam/apps/${appId}/library_600x900.jpg`;
      const steamHero = `https://steamcdn-a.akamaihd.net/steam/apps/${appId}/library_hero.jpg`;
      
      const coverExists = await checkImageExists(steamCover);
      if (coverExists) {
        return { coverUrl: steamCover, heroUrl: steamHero };
      }
    }
  } catch (err) {
    console.error('Steam Store Search error:', err);
  }
  return null;
}

export async function enrichGamesMetadata(rawGames: any[]) {
  const config = getConfig();

  const enrichedPromises = rawGames.map(async (game) => {
    let coverUrl = 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?q=80&w=600&auto=format&fit=crop';
    let heroUrl = 'https://images.unsplash.com/photo-1511512578047-dfb367046420?q=80&w=2000&auto=format&fit=crop';
    
    // 1. Try SteamCDN directly (if it's a known Steam game and has an ID)
    if (game.platform === 'STEAM' && game.id) {
      const steamCover = `https://steamcdn-a.akamaihd.net/steam/apps/${game.id}/library_600x900.jpg`;
      const steamHero = `https://steamcdn-a.akamaihd.net/steam/apps/${game.id}/library_hero.jpg`;
      
      const coverExists = await checkImageExists(steamCover);
      if (coverExists) {
        coverUrl = steamCover;
        heroUrl = steamHero; 
      }
    }

    // 2. Try Steam Store Search (for Epic / Custom games to get official Steam art without keys)
    if (coverUrl.includes('unsplash')) {
      const steamStore = await getSteamStoreAsset(game.title);
      if (steamStore) {
        coverUrl = steamStore.coverUrl;
        heroUrl = steamStore.heroUrl;
      }
    }

    // 3. Try SteamGridDB (if configured and previous steps failed)
    if (coverUrl.includes('unsplash') && config.steamGridDbKey) {
      const sgdb = await getSteamGridDbAssets(game.title, config.steamGridDbKey);
      if (sgdb) {
        coverUrl = sgdb.coverUrl || coverUrl;
        heroUrl = sgdb.heroUrl || heroUrl;
      }
    }

    let themeColor = '#000000'; // Default black, frontend will overwrite with exact color!

    return {
      ...game,
      meta: {
        coverUrl,
        heroUrl,
        themeColor,
        backgroundUrl: heroUrl,
        categories: game.categories || ['Action', 'Singleplayer']
      }
    };
  });

  return Promise.all(enrichedPromises);
}
