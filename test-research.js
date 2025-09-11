const axios = require('axios');

async function testResearchEndpoint() {
  try {
    console.log('🔬 Testing deep research endpoint...');
    
    const response = await axios.post('http://localhost:5000/api/research/deep-research', {
      query: 'artificial intelligence trends 2024',
      depth: 'shallow',
      language: 'en'
    }, {
      headers: {
        'Content-Type': 'application/json'
      }
    });

    console.log('✅ Research endpoint working!');
    console.log('Response:', response.data);
  } catch (error) {
    console.error('❌ Research endpoint error:', error.message);
    if (error.response) {
      console.error('Status:', error.response.status);
      console.error('Data:', error.response.data);
    }
  }
}

testResearchEndpoint();
