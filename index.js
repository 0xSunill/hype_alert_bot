const WebSocket = require('ws');
const axios = require('axios');
require('dotenv').config(); 


const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;

const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;


const POSITION_THRESHOLD = 250000;  // Notify if trade value > $50,000 USD
const COINS_TO_WATCH = ['BTC', 'ETH', 'SOL', 'HYPE', 'PURR', 'XRP', 'DOGE'];


const lastAlertTime = {};
const SPAM_COOLDOWN = 5000; // 5 seconds cooldown per coin

// --- TELEGRAM FUNCTION ---
async function sendTelegramMessage(message) {
    // Check if user forgot to replace placeholders
    if (TELEGRAM_BOT_TOKEN === 'YOUR_BOT_TOKEN_HERE' || TELEGRAM_CHAT_ID === 'YOUR_CHAT_ID_HERE') {
        console.error("❌ ERROR: You didn't replace the placeholder TOKEN or CHAT ID in the code!");
        return;
    }

    const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
    try {
        await axios.post(url, {
            chat_id: TELEGRAM_CHAT_ID,
            text: message,
            parse_mode: 'Markdown' // We must be careful with special chars like * and _
        });
    } catch (error) {
        if (error.response) {
            console.error(`Telegram Error ${error.response.status}:`, error.response.data);
        } else {
            console.error('Telegram Error:', error.message);
        }
    }
}

// --- HYPERLIQUID WEBSOCKET ---
function startHyperliquidBot() {
    const wsUrl = 'wss://api.hyperliquid.xyz/ws';
    const ws = new WebSocket(wsUrl);

    ws.on('open', () => {
        console.log('✅ Connected to Hyperliquid WebSocket');
        // Fixed the typo here: Removed the underscore from "Whaleb_ot"
        sendTelegramMessage('✅ Hyperliquid WhaleBot Started!');

        // Subscribe to trades for each coin in our list
        COINS_TO_WATCH.forEach(coin => {
            const msg = {
                method: "subscribe",
                subscription: {
                    type: "trades",
                    coin: coin
                }
            };
            ws.send(JSON.stringify(msg));
            console.log(`👀 Watching ${coin}...`);
        });
    });

    ws.on('message', async (data) => {
        const message = JSON.parse(data);

        // Check if the message is a trade update
        if (message.channel === 'trades' && message.data) {
            const trades = message.data; // This is an array of trades

            for (const trade of trades) {
                // Calculate Value (Price * Size)
                const price = parseFloat(trade.px);
                const size = parseFloat(trade.sz);
                const value = price * size;
                // console.log(trade.users[0]);
                // console.log(process.env.TELEGRAM_BOT_TOKEN);
                // console.log(process.env.TELEGRAM_CHAT_ID);

                // Note: The coin symbol is usually inferred from context or the subscription
                // We use the coin from the message structure if available, or fall back to the loop logic
                // But specifically for Hyperliquid trade channel, the coin isn't always inside 'trade' object
                // We will assume the coin is correct based on our subscription log.
                // A safer way in production is to map coin to subscription ID, but this works for simple usage.
                const coinSymbol = trade.coin || "Unknown";
                const user_address = trade.users[0] || "Unknown";

                if (value >= POSITION_THRESHOLD) {
                    const currentTime = Date.now();

                    // Simple spam filter
                    const spamKey = `${coinSymbol}-${trade.side}`;
                    if (lastAlertTime[spamKey] && (currentTime - lastAlertTime[spamKey] < SPAM_COOLDOWN)) {
                        continue;
                    }
                    lastAlertTime[spamKey] = currentTime;

                    // Determine Emoji based on side (B = Buy/Long, A = Sell/Short)
                    const sideEmoji = trade.side === 'B' ? '🟢 BUY/LONG' : '🔴 SELL/SHORT';

                    // Format numbers
                    const fmtValue = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
                    const fmtPrice = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(price);

                    // Handle Address (Note: Public trade feed often hides specific address)
                    // We check if 'user' or 'address' exists in the object, otherwise show 'Hidden'
                    // We also include the hash which is always available.
                    const traderAddress = trade.user || trade.address || "Hidden";
                    const tradeHash = trade.hash || "N/A";

                    // Build message (No underscores to avoid Markdown errors)
                    const alertMsg =
                        `🚨 *WHALE ALERT* 🚨\n\n` +
                        `Coin: *${coinSymbol}*\n` +
                        `Action: ${sideEmoji}\n` +
                        `Value: *${fmtValue}*\n` +
                        `Price: ${fmtPrice}\n` +
                        `Size: ${size.toFixed(4)}\n` +
                        `Address: \`${user_address}\`\n` +
                        // `Hash: \`${tradeHash}\`\n` +
                        `explorer: https://legacy.hyperdash.com/trader/${user_address}\n` +
                        `explorer2: https://hypurrscan.io/address/${user_address}\n`
                        ;

                    console.log(`[${coinSymbol}] ${sideEmoji} ${fmtValue}`);
                    await sendTelegramMessage(alertMsg);
                }
            }
        }
    });

    ws.on('close', () => {
        console.log('⚠️ Disconnected. Reconnecting in 5s...');
        setTimeout(startHyperliquidBot, 5000);
    });

    ws.on('error', (err) => {
        console.error('WebSocket Error:', err.message);
    });
}

// Start the bot
startHyperliquidBot();