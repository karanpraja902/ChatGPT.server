const { performWebSearchWithAI } = require('./dist/controllers/search');

async function testGoogleSearch() {
  try {
    console.log('Testing Google Search integration...');
    
    // Check if environment variables are set
    console.log('Environment variables:');
    console.log('GOOGLE_GENERATIVE_AI_API_KEY:', process.env.GOOGLE_GENERATIVE_AI_API_KEY ? 'Set' : 'Not set');
    console.log('GOOGLE_SEARCH_API_KEY:', process.env.GOOGLE_SEARCH_API_KEY ? 'Set' : 'Not set');
    console.log('GOOGLE_CUSTOM_SEARCH_ENGINE_ID:', process.env.GOOGLE_CUSTOM_SEARCH_ENGINE_ID ? 'Set' : 'Not set');
    
    const result = await performWebSearchWithAI('artificial intelligence latest news', 'What are the latest developments in AI?');
    
    console.log('Google Search result:', JSON.stringify(result, null, 2));
  } catch (error) {
    console.error('Google Search test failed:', error);
  }
}

testGoogleSearch();
