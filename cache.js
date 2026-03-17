import Redis from "ioredis";

import dotenv from "dotenv";
dotenv.config();

// Create Redis connections once
const primaryRedis = new Redis(6379, process.env.PRIMARY_REDIS_URL);
const readerRedis = new Redis(6379, process.env.READER_REDIS_URL);

export const cache = async (cacheKey, id_number) => {
  try {
    // Check if the cache exists
    // console.log("cache key", cacheKey);
    const cachedItem = await getCacheItem(cacheKey);
    // console.log("cachedItem", cachedItem);
    if (cachedItem) {
      console.log("Cache hit:", cachedItem);
      return true;
    }

    await setCacheItem(cacheKey, id_number);
    return false;
  } catch (error) {
    console.error("Error:", error);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Internal Server Error" }),
    };
  } finally {
    // primaryRedis.disconnect();
    // readerRedis.disconnect();
  }
};

const getCacheItem = async (key) => {
  try {
    const result = await readerRedis.get(key);
    return result;
  } catch (error) {
    console.error("Error getting cache item:", error);
    throw error;
  }
};

const setCacheItem = async (key, value) => {
  try {
    const response = await primaryRedis.set(
      key,
      JSON.stringify(value),
      "EX",
      300
    ); // 5 minutes
    console.log("Cache item set:", response);
  } catch (error) {
    console.error("Error setting cache item:", error);
    throw error;
  }
};
