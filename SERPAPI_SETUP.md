# SerpAPI Setup Guide

## Overview
This guide will help you set up SerpAPI for the web search functionality.

## Step 1: Create SerpAPI Account

1. Go to [SerpAPI](https://serpapi.com/)
2. Sign up for a free account
3. Verify your email address

## Step 2: Get Your API Key

1. Log in to your SerpAPI dashboard
2. Go to "API Key" section
3. Copy your API key (starts with a long string)

## Step 3: Configure Environment Variables

Add this to your `.env` file:

```bash
# SerpAPI Configuration
SERPAPI_KEY=your-serpapi-key-from-step-2
```

## Step 4: Test the Setup

Run the test script to verify everything works:

```bash
node test-serpapi-search.js
```

## Benefits of SerpAPI

-  **Easy Setup**: Just one API key needed
-  **Reliable**: High uptime and consistent results
-  **No Rate Limits**: Generous free tier (100 searches/month)
-  **Multiple Engines**: Google, Bing, Yahoo, etc.
-  **Real Results**: Same results as Google.com
-  **No CAPTCHA**: Handles all anti-bot measures

## API Limits

### Free Tier:
- 100 searches per month
- Perfect for development and testing

### Paid Plans:
- Starting from $50/month for 5,000 searches
- Higher limits available

## Troubleshooting

### Common Issues:

1. **"SerpAPI key not configured"**
   - Check that SERPAPI_KEY is set in your environment
   - Verify the API key is correct

2. **"No search results found"**
   - Check if your API key has remaining credits
   - Verify the search query is valid

3. **"SerpAPI Search failed"**
   - Check your internet connection
   - Verify your API key is active
   - Check SerpAPI service status

### Error Messages:
- `Invalid API key`: Your API key is incorrect
- `API key not found`: API key is missing from environment
- `Quota exceeded`: You've reached your monthly limit

## Security Notes:
- Never commit API keys to version control
- Use environment variables for all sensitive data
- Consider using different keys for development and production

## Alternative Search Engines

SerpAPI supports multiple search engines:
- Google (default)
- Bing
- Yahoo
- DuckDuckGo
- Baidu
- And more...

You can modify the search function to use different engines by changing the `engine` parameter in the `getJson` call.
