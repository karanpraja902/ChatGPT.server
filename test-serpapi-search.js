const { performWebSearchWithAI } = require('./dist/controllers/search');

async function testSerpApiSearch() {
  try {
    console.log('Testing SerpAPI Search integration...');
    
    // Check if environment variables are set
    console.log('Environment variables:');
    console.log('GOOGLE_GENERATIVE_AI_API_KEY:', process.env.GOOGLE_GENERATIVE_AI_API_KEY ? 'Set' : 'Not set');
    console.log('SERPAPI_KEY:', process.env.SERPAPI_KEY ? 'Set' : 'Not set');
    
    const result = await performWebSearchWithAI('artificial intelligence latest news', 'What are the latest developments in AI?');
    
    console.log('SerpAPI Search result:', JSON.stringify(result, null, 2));
  } catch (error) {
    console.error('SerpAPI Search test failed:', error);
  }
}

testSerpApiSearch();
