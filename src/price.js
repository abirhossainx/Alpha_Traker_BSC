const axios = require('axios');
const config = require('./config');

// In-memory price cache: { address: { price, timestamp } }
const priceCache = new Map();

/**
 * Get token price in USD from DexScreener API
 */
async function getPriceFromDexScreener(tokenAddress) {
  try {
    const url = `https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`;
    const { data } = await axios.get(url, { timeout: 10000 });

    if (data.pairs && data.pairs.length > 0) {
      // Sort by liquidity to get the most reliable pair
      const sortedPairs = data.pairs
        .filter((p) => p.chainId === 'bsc' && p.priceUsd)
        .sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));

      if (sortedPairs.length > 0) {
        return parseFloat(sortedPairs[0].priceUsd);
      }
    }
    return null;
  } catch (err) {
    console.error(`[DexScreener] Price fetch failed for ${tokenAddress}: ${err.message}`);
    return null;
  }
}

/**
 * Get token price from PancakeSwap API (fallback)
 */
async function getPriceFromPancakeSwap(tokenAddress) {
  try {
    const url = `https://api.pancakeswap.info/api/v2/tokens/${tokenAddress}`;
    const { data } = await axios.get(url, { timeout: 10000 });

    if (data.data && data.data.price) {
      return parseFloat(data.data.price);
    }
    return null;
  } catch (err) {
    console.error(`[PancakeSwap] Price fetch failed for ${tokenAddress}: ${err.message}`);
    return null;
  }
}

/**
 * Get token price in USD with caching
 * Tries: Stablecoin map → Cache → DexScreener → PancakeSwap
 */
async function getTokenPriceUSD(tokenAddress) {
  const addr = tokenAddress.toLowerCase();

  // 1. Check if it's a known stablecoin
  if (config.stablecoins[addr]) {
    return config.stablecoins[addr].price;
  }

  // 2. Check cache
  const cached = priceCache.get(addr);
  if (cached && Date.now() - cached.timestamp < config.priceCacheDuration) {
    return cached.price;
  }

  // 3. Try DexScreener first
  let price = await getPriceFromDexScreener(addr);

  // 4. Fallback to PancakeSwap
  if (price === null) {
    price = await getPriceFromPancakeSwap(addr);
  }

  // 5. Cache the result (even if null, to avoid hammering API)
  if (price !== null) {
    priceCache.set(addr, { price, timestamp: Date.now() });
  }

  return price;
}

/**
 * Calculate token value in USD
 * @param {string} contractAddress - Token contract address
 * @param {bigint|string} rawAmount - Raw token amount (with full decimals)
 * @param {number} decimals - Token decimals
 * @returns {Promise<{usdValue: number|null, price: number|null, humanAmount: number}>}
 */
async function getTokenValueInUSD(contractAddress, rawAmount, decimals) {
  const humanAmount = Number(rawAmount) / Math.pow(10, decimals);
  const price = await getTokenPriceUSD(contractAddress);

  if (price === null) {
    return { usdValue: null, price: null, humanAmount };
  }

  const usdValue = humanAmount * price;
  return { usdValue, price, humanAmount };
}

module.exports = {
  getTokenPriceUSD,
  getTokenValueInUSD,
};
