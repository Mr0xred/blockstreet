const fs = require('fs');
const axios = require('axios');
const { ethers } = require('ethers');
const readline = require('readline');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  underscore: '\x1b[4m',
  blink: '\x1b[5m',
  reverse: '\x1b[7m',
  hidden: '\x1b[8m',
  
  // Foreground colors
  black: '\x1b[30m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gray: '\x1b[90m',
  
  // Bright colors
  brightRed: '\x1b[91m',
  brightGreen: '\x1b[92m',
  brightYellow: '\x1b[93m',
  brightBlue: '\x1b[94m',
  brightMagenta: '\x1b[95m',
  brightCyan: '\x1b[96m',
  brightWhite: '\x1b[97m',
};

class BlockStreetBot {
  constructor() {
    this.config = this.loadConfig();
    this.proxyList = [];
    this.usingProxy = false;
    this.useThreads = false;
    this.maxThreads = 2;
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    this.userAgents = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:109.0) Gecko/20100101 Firefox/121.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Edg/120.0.0.0',
    ];
  }

  loadConfig() {
    const defaultConfig = {
      txCount: 1,
      swapAmount: "0.01",
      supplyAmount: "1",
      borrowAmount: "0.01",
      minDelay: 3,
      maxDelay: 5
    };

    try {
      if (fs.existsSync('config.json')) {
        const savedConfig = JSON.parse(fs.readFileSync('config.json', 'utf8'));
        return { ...defaultConfig, ...savedConfig };
      }
    } catch (err) {
      console.log(`${colors.brightYellow}${colors.bright}[WARN] Could not load config.json, using defaults${colors.reset}`);
    }

    this.saveConfig(defaultConfig);
    return defaultConfig;
  }

  saveConfig(config = null) {
    try {
      const configToSave = config || this.config;
      fs.writeFileSync('config.json', JSON.stringify(configToSave, null, 2));
      return true;
    } catch (err) {
      console.log(`${colors.brightRed}${colors.bright}[ERR] Failed to save config.json: ${err.message}${colors.reset}`);
      return false;
    }
  }

  clearScreen() {
    console.clear();
  }

  displayBanner() {
    const banner = [
      `${colors.brightCyan}${colors.bright}`,
      '██████╗ ██╗      ██████╗  ██████╗██╗  ██╗███████╗████████╗██████╗ ███████╗███████╗████████╗',
      '██╔══██╗██║     ██╔═══██╗██╔════╝██║ ██╔╝██╔════╝╚══██╔══╝██╔══██╗██╔════╝██╔════╝╚══██╔══╝',
      '██████╔╝██║     ██║   ██║██║     █████╔╝ ███████╗   ██║   ██████╔╝█████╗  █████╗     ██║   ',
      '██╔══██╗██║     ██║   ██║██║     ██╔═██╗ ╚════██║   ██║   ██╔══██╗██╔══╝  ██╔══╝     ██║   ',
      '██████╔╝███████╗╚██████╔╝╚██████╗██║  ██╗███████║   ██║   ██║  ██║███████╗███████╗   ██║   ',
      '╚═════╝ ╚══════╝ ╚═════╝  ╚═════╝╚═╝  ╚═╝╚══════╝   ╚═╝   ╚═╝  ╚═╝╚══════╝╚══════╝   ╚═╝   ',
      `${colors.reset}`,
      `${colors.brightYellow}${colors.bright}BLOCKSTREET AUTO BOT V3.0 ${colors.reset}`,
      `${colors.brightMagenta}${colors.bright}Created by: Kazuha ${colors.reset}`,
      ''
    ];
    banner.forEach(line => console.log(line));
  }

  async askThreadsOption() {
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
    console.log(`${colors.brightYellow}${colors.bright}THREADING CONFIGURATION${colors.reset}`);
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
    
    const useThreads = await this.askQuestion(
      `${colors.brightGreen}${colors.bright}Use threads for faster processing? (y/n): ${colors.reset}`
    );
    
    if (useThreads.toLowerCase() === 'y' || useThreads.toLowerCase() === 'yes') {
      this.useThreads = true;
      console.log(`${colors.brightGreen}${colors.bright}[OK] Threads enabled - Maximum 5 threads will be used${colors.reset}`);
    } else {
      this.useThreads = false;
      console.log(`${colors.brightYellow}${colors.bright}[INFO] Running in single-thread mode${colors.reset}`);
    }
    
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}\n`);
  }

  formatLogMessage(message, walletName = null, txInfo = null) {
    if (!walletName) walletName = 'System';
    
    const namePrefix = `${colors.brightCyan}${colors.bright}[${walletName}]${colors.reset}`;
    const separator = `${colors.gray}${colors.bright}|${colors.reset}`;
    
    if (txInfo && txInfo.hash) {
      return `${namePrefix} ${separator} ${colors.brightGreen}${colors.bright}TX Successful${colors.reset}\n` +
             `${namePrefix} ${separator} ${colors.brightYellow}${colors.bright}Hash: ${txInfo.hash}${colors.reset}`;
    }

    let logLevel = 'INFO';
    let cleanMessage = message;
    
    const levelMatch = message.match(/^(INFO|OK|WARN|ERR|ERROR)\s+/);
    if (levelMatch) {
      logLevel = levelMatch[1];
      cleanMessage = message.substring(levelMatch[0].length);
    }

    let levelPrefix;
    let messageColor;
    
    switch(logLevel) {
      case 'OK':
        levelPrefix = `${colors.brightGreen}${colors.bright}[OK]${colors.reset}`;
        messageColor = `${colors.brightGreen}${colors.bright}`;
        break;
      case 'WARN':
        levelPrefix = `${colors.brightYellow}${colors.bright}[WARN]${colors.reset}`;
        messageColor = `${colors.brightYellow}${colors.bright}`;
        break;
      case 'ERR':
      case 'ERROR':
        levelPrefix = `${colors.brightRed}${colors.bright}[ERR]${colors.reset}`;
        messageColor = `${colors.brightRed}${colors.bright}`;
        break;
      default:
        levelPrefix = `${colors.brightBlue}${colors.bright}[INFO]${colors.reset}`;
        messageColor = `${colors.brightWhite}${colors.bright}`;
    }

    return `${namePrefix} ${separator} ${levelPrefix} ${messageColor}${cleanMessage}${colors.reset}`;
  }

  log(message, walletName = null, txInfo = null) {
    const formattedMessage = this.formatLogMessage(message, walletName, txInfo);
    console.log(formattedMessage);
  }

  displayMenu() {
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
    console.log(`${colors.brightYellow}${colors.bright}MAIN MENU${colors.reset}`);
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);

    const menuOptions = [
      '1. SWAP',
      '2. SUPPLY',
      '3. WITHDRAW',
      '4. BORROW',
      '5. REPAY',
      '6. RUN ALL ACTIONS',
      '7. SET TRANSACTION COUNT',
      '8. DISPLAY BALANCE',
      '9. EXIT'
    ];

    menuOptions.forEach(option => {
      console.log(`${colors.brightGreen}${colors.bright}${option}${colors.reset}`);
    });

    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
    
    const proxyStatus = this.proxyList.length > 0 
      ? `${colors.brightGreen}${colors.bright}Proxy: ACTIVE (${this.proxyList.length} loaded)${colors.reset}`
      : `${colors.brightRed}${colors.bright}Proxy: DISABLED${colors.reset}`;
    
    const threadStatus = this.useThreads 
      ? `${colors.brightGreen}${colors.bright}Threads: ON (Max: ${this.maxThreads})${colors.reset}`
      : `${colors.brightYellow}${colors.bright}Threads: OFF${colors.reset}`;
    
    console.log(`${colors.brightWhite}${colors.bright}Settings: ${colors.reset}` + 
      `${colors.brightGreen}${colors.bright}TX: ${this.config.txCount} | ${colors.reset}` +
      `${colors.brightYellow}${colors.bright}Swap: ${this.config.swapAmount} | ${colors.reset}` +
      `${colors.brightCyan}${colors.bright}Supply: ${this.config.supplyAmount} | ${colors.reset}` +
      threadStatus + ` | ` +
      proxyStatus);
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
  }

  async askQuestion(query) {
    return new Promise((resolve) => {
      this.rl.question(query, resolve);
    });
  }

  async printTimer(seconds) {
    for (let remaining = seconds; remaining > 0; remaining--) {
      process.stdout.write(
        `${colors.brightCyan}${colors.bright}[System]${colors.reset}` +
        `${colors.gray}${colors.bright} | ${colors.reset}` +
        `${colors.brightBlue}${colors.bright}[INFO] ${colors.reset}` +
        `${colors.brightWhite}${colors.bright}Wait For ${colors.reset}` +
        `${colors.brightYellow}${colors.bright}${remaining} ${colors.reset}` +
        `${colors.brightWhite}${colors.bright}Seconds...${colors.reset}` +
        '\r'
      );
      await this.sleep(1000);
    }
    process.stdout.write(' '.repeat(80) + '\r');
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  randomUA() {
    return this.userAgents[Math.floor(Math.random() * this.userAgents.length)];
  }

  initializeProxy() {
    try {
      if (fs.existsSync('proxy.txt')) {
        const proxies = fs.readFileSync('proxy.txt', 'utf8').trim().split('\n').filter(Boolean);
        if (proxies.length > 0) {
          this.proxyList = proxies.map(p => this.parseProxy(p.trim()));
          this.usingProxy = true;
          this.log(`OK Loaded ${this.proxyList.length} proxy(ies) from proxy.txt`, 'System');
        } else {
          this.log('WARN No proxy found in proxy.txt', 'System');
        }
      } else {
        this.log('INFO No proxy.txt found, using no proxy', 'System');
      }
    } catch (err) {
      this.log('WARN Failed to load proxy', 'System');
    }
  }

  getRandomProxy() {
    if (!this.usingProxy || this.proxyList.length === 0) return null;
    return this.proxyList[Math.floor(Math.random() * this.proxyList.length)];
  }

  parseProxy(proxyLine) {
    let proxy = proxyLine.trim();
    proxy = proxy.replace(/^https?:\/\//, '');
    
    if (proxy.match(/^[^:]+:[^@]+@[^:]+:\d+$/)) {
      return `http://${proxy}`;
    }
    
    const parts = proxy.split(':');
    if (parts.length === 4) {
      const [host, port, user, pass] = parts;
      if (!isNaN(port)) {
        return `http://${user}:${pass}@${host}:${port}`;
      }
    }
    
    if (parts.length === 2 && !isNaN(parts[1])) {
      return `http://${proxy}`;
    }
    
    return `http://${proxy}`;
  }

  createAxios(proxy = null, ua) {
    const config = {
      headers: {
        'User-Agent': ua,
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Priority': 'u=1, i',
        'Sec-Ch-Ua': '"Brave";v="141", "Not?A_Brand";v="8", "Chromium";v="141"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': '"Windows"',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-site',
        'Sec-Gpc': '1',
        'Referer': 'https://blockstreet.money/',
      },
    };
    if (proxy) {
      config.httpsAgent = new HttpsProxyAgent(proxy);
    }
    return axios.create(config);
  }

  extractSessionId(response) {
    const setCookies = response.headers['set-cookie'];
    if (setCookies && setCookies.length > 0) {
      const cookieStr = setCookies[0].split(';')[0];
      const parts = cookieStr.split('=');
      if (parts[0].trim() === 'gfsessionid') {
        return parts[1];
      }
    }
    return null;
  }

  getRandomAmount() {
    return (Math.random() * (0.015 - 0.01) + 0.01).toFixed(4);
  }

  loadPrivateKeys() {
    try {
      const keys = fs.readFileSync('pv.txt', 'utf8').trim().split('\n').filter(Boolean);
      const parsedKeys = keys.map((line, index) => {
        const parts = line.trim().split(':');
        return {
          privateKey: parts[0].trim(),
          name: parts[1] ? parts[1].trim() : `Wallet${index + 1}`
        };
      });
      this.log(`OK Loaded ${parsedKeys.length} private key(s) from pv.txt`, 'System');
      return parsedKeys;
    } catch (err) {
      this.log('ERR Could not read pv.txt file', 'System');
      return [];
    }
  }

  async loginWithPrivateKey(keyData) {
    try {
      const wallet = new ethers.Wallet(keyData.privateKey);
      const address = wallet.address;
      
      this.log(`INFO Logging in wallet...`, keyData.name);
      
      const ua = this.randomUA();
      const proxy = this.getRandomProxy();
      const api = this.createAxios(proxy, ua);
      
      let res = await api.get('https://api.blockstreet.money/api/account/signnonce', {
        headers: { ...api.defaults.headers, 'Cookie': 'gfsessionid=' }
      });
      
      let sessionId = this.extractSessionId(res);
      const nonce = res.data.data.signnonce;
      
      const now = new Date();
      const issuedAt = now.toISOString();
      const expirationTime = new Date(now.getTime() + 120000).toISOString();
      const message = `blockstreet.money wants you to sign in with your Ethereum account:\n${address}\n\nWelcome to Block Street\n\nURI: https://blockstreet.money\nVersion: 1\nChain ID: 1\nNonce: ${nonce}\nIssued At: ${issuedAt}\nExpiration Time: ${expirationTime}`;
      const signature = await wallet.signMessage(message);
      
      const body = {
        address,
        nonce,
        signature,
        chainId: 1,
        issuedAt,
        expirationTime
      };
      
      const postHeaders = {
        ...api.defaults.headers,
        'Content-Type': 'application/json',
        'Cookie': sessionId ? `gfsessionid=${sessionId}` : 'gfsessionid='
      };
      
      res = await axios.post('https://api.blockstreet.money/api/account/signverify', body, { headers: postHeaders });
      
      if (res.data.code === 0) {
        const newSessionId = this.extractSessionId(res);
        if (newSessionId) sessionId = newSessionId;
        
        this.log(`OK Successfully logged in: ${address}`, keyData.name);
        return { address, privateKey: keyData.privateKey, sessionId, name: keyData.name };
      } else {
        this.log(`ERR Login failed for ${address}`, keyData.name);
        return null;
      }
    } catch (err) {
      this.log(`ERR Login error: ${err.message}`, keyData.name);
      return null;
    }
  }

  async checkBalance(walletData) {
    try {
      const { sessionId, name } = walletData;
      
      const ua = this.randomUA();
      const proxy = this.getRandomProxy();
      const api = this.createAxios(proxy, ua);
      const baseHeaders = {
        ...api.defaults.headers,
        'Cookie': `gfsessionid=${sessionId}`,
      };
      
      const res = await axios.get('https://api.blockstreet.money/api/account/assets', { headers: baseHeaders });
      const assets = res.data.data || [];
      
      console.log(`${colors.brightMagenta}${colors.bright}\n>>> ${name} - Balance <<<${colors.reset}`);
      console.log(`${colors.brightCyan}${colors.bright}${'-'.repeat(40)}${colors.reset}`);
      
      if (assets.length === 0) {
        this.log('INFO No assets found', name);
      } else {
        assets.forEach(asset => {
          const available = parseFloat(asset.available_amount || 0).toFixed(4);
          const supplied = parseFloat(asset.supplied_amount || 0).toFixed(4);
          this.log(`INFO ${asset.symbol}: Available: ${available} | Supplied: ${supplied}`, name);
        });
      }
      
      return assets;
    } catch (err) {
      this.log(`ERR Failed to check balance: ${err.message}`, walletData.name);
      return [];
    }
  }

  async performSwap(walletData) {
    try {
      const { address, sessionId, name } = walletData;
      
      for (let i = 0; i < this.config.txCount; i++) {
        console.log(`${colors.brightMagenta}${colors.bright}\n--- Transaction ${i+1}/${this.config.txCount} ---${colors.reset}`);
        this.log(`INFO Performing swap...`, name);
        
        const ua = this.randomUA();
        const proxy = this.getRandomProxy();
        const api = this.createAxios(proxy, ua);
        const baseHeaders = {
          ...api.defaults.headers,
          'Cookie': `gfsessionid=${sessionId}`,
        };
        
        async function apiReq(method, url, data = null) {
          const config = { method, url, headers: baseHeaders };
          if (data) {
            config.data = data;
            config.headers['Content-Type'] = 'application/json';
          }
          const res = await axios(config);
          return res;
        }
        
        let res = await apiReq('GET', 'https://api.blockstreet.money/api/account/assets');
        const assets = res.data.data || [];
        
        res = await apiReq('GET', 'https://api.blockstreet.money/api/swap/token_list');
        const tokens = res.data.data || [];
        const bsdToken = tokens.find(t => t.symbol === 'BSD');
        const borrowTokens = tokens.filter(t => t.type === 'B');
        
        if (borrowTokens.length > 0 && bsdToken) {
          const toToken = borrowTokens[Math.floor(Math.random() * borrowTokens.length)];
          const from_amount = this.config.swapAmount;
          const bsdAvailable = assets.find(a => a.symbol === 'BSD') ? parseFloat(assets.find(a => a.symbol === 'BSD').available_amount) : 0;
          
          if (bsdAvailable >= parseFloat(from_amount)) {
            const to_amount = (parseFloat(from_amount) * parseFloat(bsdToken.price) / parseFloat(toToken.price)).toFixed(6);
            res = await apiReq('POST', 'https://api.blockstreet.money/api/swap', { 
              from_symbol: 'BSD', 
              to_symbol: toToken.symbol, 
              from_amount, 
              to_amount 
            });
            if (res.data && res.data.code === 0) {
              this.log(`OK Swapped ${from_amount} BSD to ${to_amount} ${toToken.symbol} - Successful`, name);
            } else {
              this.log('ERR Swap failed', name);
            }
          } else {
            this.log('WARN Not enough BSD for swap', name);
          }
        }
        
        if (i < this.config.txCount - 1) {
          const delay = Math.floor(Math.random() * (this.config.maxDelay - this.config.minDelay + 1)) + this.config.minDelay;
          await this.printTimer(delay);
        }
      }
    } catch (err) {
      this.log(`ERR Swap error: ${err.message}`, walletData.name);
    }
  }

  async performSupply(walletData) {
    try {
      const { address, sessionId, name } = walletData;
      
      for (let i = 0; i < this.config.txCount; i++) {
        console.log(`${colors.brightMagenta}${colors.bright}\n--- Transaction ${i+1}/${this.config.txCount} ---${colors.reset}`);
        this.log(`INFO Performing supply...`, name);
        
        const ua = this.randomUA();
        const proxy = this.getRandomProxy();
        const api = this.createAxios(proxy, ua);
        const baseHeaders = {
          ...api.defaults.headers,
          'Cookie': `gfsessionid=${sessionId}`,
        };
        
        async function apiReq(method, url, data = null) {
          const config = { method, url, headers: baseHeaders };
          if (data) {
            config.data = data;
            config.headers['Content-Type'] = 'application/json';
          }
          const res = await axios(config);
          return res;
        }
        
        let res = await apiReq('GET', 'https://api.blockstreet.money/api/account/assets');
        const assets = res.data.data || [];
        
        const availableAssets = assets.filter(a => 
          parseFloat(a.available_amount || 0) > 0
        );
        
        if (availableAssets.length > 0) {
          const assetToSupply = availableAssets[i % availableAssets.length];
          const available = parseFloat(assetToSupply.available_amount);
          
          let supplyAmount = this.config.supplyAmount;
          
          if (available < parseFloat(supplyAmount)) {
            supplyAmount = (available * 0.9).toFixed(4);
          }
          
          if (parseFloat(supplyAmount) > 0) {
            res = await apiReq('POST', 'https://api.blockstreet.money/api/supply', { 
              symbol: assetToSupply.symbol, 
              amount: supplyAmount 
            });
            
            if (res.data && res.data.code === 0) {
              this.log(`OK Supplied ${supplyAmount} ${assetToSupply.symbol} - Successful`, name);
            } else {
              this.log(`ERR Failed to supply ${assetToSupply.symbol}`, name);
            }
          } else {
            this.log(`WARN Insufficient ${assetToSupply.symbol} balance for supply`, name);
          }
        } else {
          this.log('WARN No assets available for supply', name);
        }
        
        if (i < this.config.txCount - 1) {
          const delay = Math.floor(Math.random() * (this.config.maxDelay - this.config.minDelay + 1)) + this.config.minDelay;
          await this.printTimer(delay);
        }
      }
    } catch (err) {
      this.log(`ERR Supply error: ${err.message}`, walletData.name);
    }
  }

  async performWithdraw(walletData) {
    try {
      const { address, sessionId, name } = walletData;
      this.log(`INFO Performing withdraw...`, name);
      
      const ua = this.randomUA();
      const proxy = this.getRandomProxy();
      const api = this.createAxios(proxy, ua);
      const baseHeaders = {
        ...api.defaults.headers,
        'Cookie': `gfsessionid=${sessionId}`,
      };
      
      async function apiReq(method, url, data = null) {
        const config = { method, url, headers: baseHeaders };
        if (data) {
          config.data = data;
          config.headers['Content-Type'] = 'application/json';
        }
        const res = await axios(config);
        return res;
      }
      
      let res = await apiReq('GET', 'https://api.blockstreet.money/api/my/supply');
      const supplies = res.data.data || [];
      
      for (const supply of supplies) {
        if (parseFloat(supply.amount || 0) > 0) {
          const withdrawAmount = (parseFloat(supply.amount) * 0.5).toFixed(4);
          
          res = await apiReq('POST', 'https://api.blockstreet.money/api/withdraw', { 
            symbol: supply.symbol, 
            amount: withdrawAmount 
          });
          
          if (res.data && res.data.code === 0) {
            this.log(`OK Withdraw ${withdrawAmount} ${supply.symbol} - Successful`, name);
          } else {
            this.log(`ERR Failed to withdraw ${supply.symbol}`, name);
          }
          
          await this.sleep(1000);
        }
      }
      
      if (supplies.length === 0 || supplies.every(s => parseFloat(s.amount || 0) === 0)) {
        this.log('WARN No supplied assets to withdraw', name);
      }
    } catch (err) {
      this.log(`ERR Withdraw error: ${err.message}`, walletData.name);
    }
  }

  async performBorrow(walletData) {
    try {
      const { address, sessionId, name } = walletData;
      
      for (let i = 0; i < this.config.txCount; i++) {
        console.log(`${colors.brightMagenta}${colors.bright}\n--- Transaction ${i+1}/${this.config.txCount} ---${colors.reset}`);
        this.log(`INFO Performing borrow...`, name);
        
        const ua = this.randomUA();
        const proxy = this.getRandomProxy();
        const api = this.createAxios(proxy, ua);
        const baseHeaders = {
          ...api.defaults.headers,
          'Cookie': `gfsessionid=${sessionId}`,
        };
        
        async function apiReq(method, url, data = null) {
          const config = { method, url, headers: baseHeaders };
          if (data) {
            config.data = data;
            config.headers['Content-Type'] = 'application/json';
          }
          const res = await axios(config);
          return res;
        }
        
        let res = await apiReq('GET', 'https://api.blockstreet.money/api/market/borrow');
        const borrowables = (res.data.data || []).filter(b => b.type === 'B');
        
        if (borrowables.length > 0) {
          const toBorrow = borrowables[Math.floor(Math.random() * borrowables.length)];
          const amount = this.config.borrowAmount;
          res = await apiReq('POST', 'https://api.blockstreet.money/api/borrow', { symbol: toBorrow.symbol, amount });
          if (res.data && res.data.code === 0) {
            this.log(`OK Borrowed ${amount} ${toBorrow.symbol} - Successful`, name);
          } else {
            this.log('ERR Borrow failed', name);
          }
        } else {
          this.log('WARN No borrowable tokens available', name);
        }
        
        if (i < this.config.txCount - 1) {
          const delay = Math.floor(Math.random() * (this.config.maxDelay - this.config.minDelay + 1)) + this.config.minDelay;
          await this.printTimer(delay);
        }
      }
    } catch (err) {
      this.log(`ERR Borrow error: ${err.message}`, walletData.name);
    }
  }

  async performRepay(walletData) {
    try {
      const { address, sessionId, name } = walletData;
      this.log(`INFO Performing repay...`, name);
      
      const ua = this.randomUA();
      const proxy = this.getRandomProxy();
      const api = this.createAxios(proxy, ua);
      const baseHeaders = {
        ...api.defaults.headers,
        'Cookie': `gfsessionid=${sessionId}`,
      };
      
      async function apiReq(method, url, data = null) {
        const config = { method, url, headers: baseHeaders };
        if (data) {
          config.data = data;
          config.headers['Content-Type'] = 'application/json';
        }
        const res = await axios(config);
        return res;
      }
      
      let res = await apiReq('GET', 'https://api.blockstreet.money/api/my/borrow');
      const myBorrows = (res.data.data || []).filter(b => b.symbol && parseFloat(b.amount) > 0);
      
      if (myBorrows.length > 0) {
        const toRepay = myBorrows[Math.floor(Math.random() * myBorrows.length)];
        const repayAmount = this.getRandomAmount();
        if (parseFloat(toRepay.amount) >= parseFloat(repayAmount)) {
          res = await apiReq('POST', 'https://api.blockstreet.money/api/repay', { symbol: toRepay.symbol, amount: repayAmount });
          if (res.data && res.data.code === 0) {
            this.log(`OK Repaid ${repayAmount} ${toRepay.symbol} - Successful`, name);
          } else {
            this.log('ERR Repay failed', name);
          }
        }
      } else {
        this.log('WARN No active borrows to repay', name);
      }
    } catch (err) {
      this.log(`ERR Repay error: ${err.message}`, walletData.name);
    }
  }

  async processWalletsWithThreads(walletsToProcess, actionType) {
    if (!this.useThreads) {
      // Process normally without threads
      for (const keyData of walletsToProcess) {
        const walletData = await this.loginWithPrivateKey(keyData);
        if (walletData) {
          console.log(`${colors.brightMagenta}${colors.bright}\n>>> Processing ${walletData.name} <<<${colors.reset}`);
          console.log(`${colors.brightCyan}${colors.bright}${'-'.repeat(40)}${colors.reset}`);
          
          switch(actionType) {
            case 'swap':
              await this.performSwap(walletData);
              break;
            case 'supply':
              await this.performSupply(walletData);
              break;
            case 'withdraw':
              await this.performWithdraw(walletData);
              break;
            case 'borrow':
              await this.performBorrow(walletData);
              break;
            case 'repay':
              await this.performRepay(walletData);
              break;
            case 'all':
              console.log(`${colors.brightBlue}${colors.bright}\n-> Step 1: Check Balance${colors.reset}`);
              await this.checkBalance(walletData);
              console.log(`${colors.brightBlue}${colors.bright}\n-> Step 2: Swap${colors.reset}`);
              await this.performSwap(walletData);
              console.log(`${colors.brightBlue}${colors.bright}\n-> Step 3: Supply${colors.reset}`);
              await this.performSupply(walletData);
              console.log(`${colors.brightBlue}${colors.bright}\n-> Step 4: Borrow${colors.reset}`);
              await this.performBorrow(walletData);
              console.log(`${colors.brightBlue}${colors.bright}\n-> Step 5: Repay${colors.reset}`);
              await this.performRepay(walletData);
              console.log(`${colors.brightBlue}${colors.bright}\n-> Step 6: Withdraw${colors.reset}`);
              await this.performWithdraw(walletData);
              break;
          }
        }
      }
    } else {
      // Process with threads
      console.log(`${colors.brightGreen}${colors.bright}[INFO] Processing with ${Math.min(walletsToProcess.length, this.maxThreads)} threads...${colors.reset}`);
      
      const chunks = [];
      const chunkSize = Math.ceil(walletsToProcess.length / this.maxThreads);
      
      for (let i = 0; i < walletsToProcess.length; i += chunkSize) {
        chunks.push(walletsToProcess.slice(i, i + chunkSize));
      }
      
      const workerPromises = chunks.map((chunk, index) => {
        return new Promise((resolve, reject) => {
          const worker = new Worker(__filename, {
            workerData: {
              wallets: chunk,
              actionType: actionType,
              config: this.config,
              proxyList: this.proxyList,
              threadId: index + 1
            }
          });
          
          worker.on('message', (msg) => {
            if (msg.type === 'log') {
              console.log(msg.message);
            }
          });
          
          worker.on('error', reject);
          worker.on('exit', (code) => {
            if (code !== 0) {
              reject(new Error(`Worker stopped with exit code ${code}`));
            } else {
              resolve();
            }
          });
        });
      });
      
      await Promise.all(workerPromises);
    }
  }

  async setTransactionCount() {
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
    console.log(`${colors.brightYellow}${colors.bright}SET TRANSACTION COUNT & AMOUNTS${colors.reset}`);
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);

    let configChanged = false;

    const txCount = await this.askQuestion(`${colors.brightGreen}${colors.bright}Enter transaction count [${this.config.txCount}]: ${colors.reset}`);
    if (txCount) {
      this.config.txCount = parseInt(txCount) || 1;
      configChanged = true;
      this.log(`OK Transaction count set to ${this.config.txCount}`, 'System');
    }

    const swapAmount = await this.askQuestion(`${colors.brightGreen}${colors.bright}Enter swap amount [${this.config.swapAmount}]: ${colors.reset}`);
    if (swapAmount) {
      this.config.swapAmount = swapAmount;
      configChanged = true;
      this.log(`OK Swap amount set to ${this.config.swapAmount}`, 'System');
    }

    const supplyAmount = await this.askQuestion(`${colors.brightGreen}${colors.bright}Enter supply amount [${this.config.supplyAmount}]: ${colors.reset}`);
    if (supplyAmount) {
      this.config.supplyAmount = supplyAmount;
      configChanged = true;
      this.log(`OK Supply amount set to ${this.config.supplyAmount}`, 'System');
    }

    const borrowAmount = await this.askQuestion(`${colors.brightGreen}${colors.bright}Enter borrow amount [${this.config.borrowAmount}]: ${colors.reset}`);
    if (borrowAmount) {
      this.config.borrowAmount = borrowAmount;
      configChanged = true;
      this.log(`OK Borrow amount set to ${this.config.borrowAmount}`, 'System');
    }

    const minDelay = await this.askQuestion(`${colors.brightGreen}${colors.bright}Enter minimum delay (seconds) [${this.config.minDelay}]: ${colors.reset}`);
    if (minDelay) {
      this.config.minDelay = parseInt(minDelay) || 3;
      configChanged = true;
      this.log(`OK Minimum delay set to ${this.config.minDelay} seconds`, 'System');
    }

    const maxDelay = await this.askQuestion(`${colors.brightGreen}${colors.bright}Enter maximum delay (seconds) [${this.config.maxDelay}]: ${colors.reset}`);
    if (maxDelay) {
      this.config.maxDelay = parseInt(maxDelay) || 5;
      configChanged = true;
      this.log(`OK Maximum delay set to ${this.config.maxDelay} seconds`, 'System');
    }

    if (configChanged) {
      if (this.saveConfig()) {
        this.log('OK Configuration saved to config.json', 'System');
      }
    }

    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
  }

  async displayBalanceForAll() {
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
    console.log(`${colors.brightYellow}${colors.bright}BALANCE CHECK FOR ALL WALLETS${colors.reset}`);
    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);

    const keys = this.loadPrivateKeys();
    if (keys.length > 0) {
      console.log(`${colors.brightGreen}${colors.bright}\n=== WALLETS ===${colors.reset}`);
      for (const keyData of keys) {
        const walletData = await this.loginWithPrivateKey(keyData);
        if (walletData) {
          await this.checkBalance(walletData);
        }
      }
    }

    console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
  }

  async run() {
    this.clearScreen();
    this.displayBanner();
    
    // Ask for threads option at startup
    await this.askThreadsOption();
    
    this.initializeProxy();
    
    let running = true;
    
    while (running) {
      this.displayMenu();
      const choice = await this.askQuestion(`${colors.brightGreen}${colors.bright}Select option (1-9): ${colors.reset}`);
      
      switch(choice) {
        case '1': // Swap
        case '2': // Supply
        case '3': // Withdraw
        case '4': // Borrow
        case '5': // Repay
        case '6': // Run All Actions
          const keys = this.loadPrivateKeys();
          
          if (keys.length === 0) {
            this.log('ERR No wallets found to process', 'System');
            break;
          }
          
          let actionType = '';
          let title = '';
          
          switch(choice) {
            case '1':
              actionType = 'swap';
              title = 'SWAP TRANSACTIONS';
              break;
            case '2':
              actionType = 'supply';
              title = 'SUPPLY TRANSACTIONS';
              break;
            case '3':
              actionType = 'withdraw';
              title = 'WITHDRAW TRANSACTIONS';
              break;
            case '4':
              actionType = 'borrow';
              title = 'BORROW TRANSACTIONS';
              break;
            case '5':
              actionType = 'repay';
              title = 'REPAY TRANSACTIONS';
              break;
            case '6':
              actionType = 'all';
              title = 'AUTO ALL PROCESS';
              break;
          }
          
          console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
          console.log(`${colors.brightYellow}${colors.bright}${title}${colors.reset}`);
          console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
          
          await this.processWalletsWithThreads(keys, actionType);
          
          console.log(`\n${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
          console.log(`${colors.brightGreen}${colors.bright}${title} COMPLETED!${colors.reset}`);
          console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
          break;
          
        case '7': // Set Transaction Count
          await this.setTransactionCount();
          break;
          
        case '8': // Display Balance
          await this.displayBalanceForAll();
          break;
          
        case '9': // Exit
          running = false;
          console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
          console.log(`${colors.brightMagenta}${colors.bright}Created by: Kazuha - VIP ONLY${colors.reset}`);
          this.log('INFO Thank you for using BlockStreet Auto Bot!', 'System');
          this.log('INFO Exiting...', 'System');
          console.log(`${colors.brightCyan}${colors.bright}${'═'.repeat(60)}${colors.reset}`);
          await this.sleep(1000);
          break;
          
        default:
          this.log('ERR Invalid choice! Please select 1-9.', 'System');
      }
      
      if (running && choice !== '9') {
        await this.askQuestion(`${colors.brightYellow}${colors.bright}\nPress Enter to continue...${colors.reset}`);
        this.clearScreen();
        this.displayBanner();
      }
    }
    
    this.rl.close();
  }
}

// Worker thread code
if (!isMainThread) {
  (async () => {
    const { wallets, actionType, config, proxyList, threadId } = workerData;
    const bot = new BlockStreetBot();
    bot.config = config;
    bot.proxyList = proxyList;
    
    for (const keyData of wallets) {
      try {
        const walletData = await bot.loginWithPrivateKey(keyData);
        if (walletData) {
          parentPort.postMessage({
            type: 'log',
            message: bot.formatLogMessage(`INFO Thread ${threadId}: Processing ${walletData.name}`, walletData.name)
          });
          
          switch(actionType) {
            case 'swap':
              await bot.performSwap(walletData);
              break;
            case 'supply':
              await bot.performSupply(walletData);
              break;
            case 'withdraw':
              await bot.performWithdraw(walletData);
              break;
            case 'borrow':
              await bot.performBorrow(walletData);
              break;
            case 'repay':
              await bot.performRepay(walletData);
              break;
            case 'all':
              await bot.checkBalance(walletData);
              await bot.performSwap(walletData);
              await bot.performSupply(walletData);
              await bot.performBorrow(walletData);
              await bot.performRepay(walletData);
              await bot.performWithdraw(walletData);
              break;
          }
          
          parentPort.postMessage({
            type: 'log',
            message: bot.formatLogMessage(`OK Thread ${threadId}: Completed ${walletData.name}`, walletData.name)
          });
        }
      } catch (err) {
        parentPort.postMessage({
          type: 'log',
          message: bot.formatLogMessage(`ERR Thread ${threadId}: ${err.message}`, keyData.name)
        });
      }
    }
  })();
}

// Main execution
if (isMainThread) {
  (async () => {
    try {
      const bot = new BlockStreetBot();
      await bot.run();
    } catch (error) {
      console.error(`${colors.brightRed}${colors.bright}[ERR] Fatal Error: ${error.message}${colors.reset}`);
      process.exit(1);
    }
  })();
}

process.on('SIGINT', () => {
  console.log(`\n${colors.brightCyan}${colors.bright}[System]${colors.reset} ${colors.gray}${colors.bright}|${colors.reset} ${colors.brightRed}${colors.bright}[ERR] Bot stopped by user${colors.reset}`);
  process.exit(0);
});

process.on('uncaughtException', (error) => {
  console.error(`${colors.brightRed}${colors.bright}[ERR] Uncaught Exception: ${error.message}${colors.reset}`);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error(`${colors.brightRed}${colors.bright}[ERR] Unhandled Rejection: ${reason}${colors.reset}`);
  process.exit(1);
});
