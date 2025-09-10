# Google Custom Search API Setup Guide

## Overview
This guide will help you set up Google Custom Search API for the web search functionality.

## Step 1: Enable Google Custom Search API

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Navigate to "APIs & Services" > "Library"
4. Search for "Custom Search API"
5. Click on it and press "Enable"

## Step 2: Create API Credentials

1. Go to "APIs & Services" > "Credentials"
2. Click "Create Credentials" > "API Key"
3. Copy the generated API key
4. (Optional) Restrict the API key to only Custom Search API for security

## Step 3: Create Custom Search Engine

1. Go to [Google Custom Search Engine](https://cse.google.com/)
2. Click "Add" to create a new search engine
3. In "Sites to search", enter `*` to search the entire web
4. Give your search engine a name
5. Click "Create"
6. Click on your created search engine
7. Go to "Setup" > "Basics"
8. Copy the "Search engine ID" (starts with a long string)

## Step 4: Configure Environment Variables

Add these to your `.env` file:

```bash
# Google Search API Configuration
GOOGLE_SEARCH_API_KEY=your-api-key-from-step-2
GOOGLE_CUSTOM_SEARCH_ENGINE_ID=your-search-engine-id-from-step-3
```

## Step 5: Test the Setup

Run the test script to verify everything works:

```bash
node test-google-search.js
```

## Troubleshooting

### Common Issues:

1. **"Request contains an invalid argument"**
   - Check that your API key is correct
   - Verify the Custom Search Engine ID is correct
   - Ensure the Custom Search API is enabled

2. **"API key not valid"**
   - Verify the API key is copied correctly
   - Check if the API key has proper permissions
   - Ensure billing is enabled (required for Custom Search API)

3. **"No search results found"**
   - Check if your Custom Search Engine is configured to search the web (`*`)
   - Verify the search query is valid

### API Limits:
- Free tier: 100 queries per day
- Paid tier: Up to 10,000 queries per day
- Each query can return up to 10 results

## Security Notes:
- Never commit API keys to version control
- Use environment variables for all sensitive data
- Consider restricting API keys to specific IP addresses in production
