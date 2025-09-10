"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.performWebSearchWithAI = void 0;
const google_genai_1 = require("@langchain/google-genai");
const google_genai_2 = require("@langchain/google-genai");
const memory_1 = require("langchain/vectorstores/memory");
const textsplitters_1 = require("@langchain/textsplitters");
const prompts_1 = require("@langchain/core/prompts");
const combine_documents_1 = require("langchain/chains/combine_documents");
const retrieval_1 = require("langchain/chains/retrieval");
const { getJson } = require('serpapi');
// Initialize LangChain components
let llm;
let embeddings;
let serpApiKey;
const initializeLangChain = () => {
    console.log("Initializing LangChain");
    // Check for required API keys
    const googleApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (!googleApiKey) {
        console.error(' GOOGLE_GENERATIVE_AI_API_KEY not found. Web search will not work.');
        return;
    }
    if (!llm) {
        try {
            llm = new google_genai_1.ChatGoogleGenerativeAI({
                model: "gemini-1.5-flash",
                apiKey: googleApiKey,
            });
            console.log('LLM initialized successfully');
        }
        catch (error) {
            console.error(' Failed to initialize LLM:', error);
        }
    }
    if (!embeddings) {
        try {
            console.log("Initializing embeddings");
            embeddings = new google_genai_2.GoogleGenerativeAIEmbeddings({
                modelName: 'text-embedding-004',
                apiKey: googleApiKey,
            });
            console.log(' Embeddings initialized successfully');
        }
        catch (error) {
            console.error(' Failed to initialize embeddings:', error);
        }
    }
    if (!serpApiKey) {
        console.log("Initializing SerpAPI key");
        serpApiKey = process.env.SERPAPI_KEY || '';
        if (!serpApiKey) {
            console.warn(' SerpAPI key not found. Web search functionality will be limited.');
            console.log('Required environment variable: SERPAPI_KEY');
        }
        else {
            console.log(' SerpAPI key found');
        }
    }
};
// Initialize on module load
initializeLangChain();
// SerpAPI Search function
const performSerpApiSearch = async (query) => {
    try {
        console.log(' Performing SerpAPI Search for:', query);
        // Validate required parameters
        if (!serpApiKey) {
            throw new Error('SerpAPI key not configured');
        }
        if (!query || query.trim().length === 0) {
            throw new Error('Search query cannot be empty');
        }
        const response = await getJson({
            engine: "google",
            q: query.trim(),
            api_key: serpApiKey,
            num: 5, // Number of results
        });
        if (!response.organic_results || response.organic_results.length === 0) {
            console.log('No search results found');
            return [];
        }
        const searchResults = response.organic_results.map((result) => ({
            title: result.title || 'No title',
            snippet: result.snippet || 'No description available',
            url: result.link || '#',
            source: 'Google Search (via SerpAPI)'
        }));
        console.log(` Found ${searchResults.length} search results`);
        return searchResults;
    }
    catch (error) {
        console.error(' SerpAPI Search error:', error);
        // Provide more specific error information
        if (error.response && error.response.data) {
            console.error('API Error details:', error.response.data);
        }
        throw new Error(`SerpAPI Search failed: ${error.message}`);
    }
};
// Single function to perform web search with AI
const performWebSearchWithAI = async (query, userQuestion) => {
    try {
        console.log(" Performing web search with AI");
        // Check if components are initialized
        if (!llm || !embeddings) {
            console.error(' LangChain components not initialized');
            return {
                answer: "I'm sorry, but the AI search system is not properly configured. Please try again later.",
                searchResults: [],
                sources: []
            };
        }
        if (!serpApiKey) {
            console.warn(' SerpAPI key not available');
            return {
                answer: "I'm sorry, but web search is not currently available. Please check the SerpAPI configuration.",
                searchResults: [],
                sources: []
            };
        }
        // Perform SerpAPI Search
        let searchResults;
        try {
            console.log(" Performing SerpAPI Search...");
            searchResults = await performSerpApiSearch(query);
            console.log(` SerpAPI Search completed: ${searchResults.length} results`);
        }
        catch (searchError) {
            console.error(" SerpAPI Search error:", searchError);
            return {
                answer: "I encountered an error while searching the web. Please check if the SerpAPI service is available and try again.",
                searchResults: [],
                sources: []
            };
        }
        if (!searchResults || searchResults.length === 0) {
            return {
                answer: "I couldn't find any relevant information for your query.",
                searchResults: [],
                sources: []
            };
        }
        // Convert search results to documents for processing
        const docs = searchResults.map((result, index) => ({
            pageContent: `${result.title}\n\n${result.snippet}`,
            metadata: {
                title: result.title,
                url: result.url,
                source: result.source
            }
        }));
        console.log("Converted to docs:", docs.length);
        // Split documents for processing
        const textSplitter = new textsplitters_1.RecursiveCharacterTextSplitter({
            chunkSize: 800,
            chunkOverlap: 100,
        });
        console.log("Splitting documents");
        const splitDocs = await textSplitter.splitDocuments(docs);
        console.log("Split docs:", splitDocs);
        // Create vector store
        console.log(" Creating vector store...");
        let vectorStore;
        try {
            vectorStore = await memory_1.MemoryVectorStore.fromDocuments(splitDocs, embeddings);
            console.log(" Vector store created successfully");
        }
        catch (vectorError) {
            console.error(" Vector store creation failed:", vectorError);
            // Handle quota errors in vector store creation
            if (vectorError.message && (vectorError.message.includes('429') || vectorError.message.includes('quota'))) {
                return {
                    answer: "I've reached the API quota limit for embeddings. Please try again tomorrow or check your Google AI billing settings.",
                    searchResults: [],
                    sources: []
                };
            }
            return {
                answer: "I encountered an error while processing the search results. Please try again.",
                searchResults: [],
                sources: []
            };
        }
        // Create question answering prompt
        const questionAnsweringPrompt = prompts_1.ChatPromptTemplate.fromMessages([
            [
                "system",
                `You are a helpful AI assistant. Answer the user's questions based on the provided context from web search results. 
        
        Guidelines:
        - Provide accurate and relevant answers based on the context
        - If the context doesn't contain enough information, say so
        - Cite sources when possible
        - Keep answers concise but informative
        - If you're unsure about something, acknowledge the uncertainty
        
        Context: {context}`
            ],
            ["human", "{input}"],
        ]);
        console.log("Question answering prompt:", questionAnsweringPrompt);
        // Create document chain
        console.log(" Creating document chain...");
        let combineDocsChain;
        try {
            combineDocsChain = await (0, combine_documents_1.createStuffDocumentsChain)({
                llm,
                prompt: questionAnsweringPrompt,
            });
            console.log(" Document chain created successfully");
        }
        catch (chainError) {
            console.error(" Document chain creation failed:", chainError);
            return {
                answer: "I encountered an error while setting up the analysis system. Please try again.",
                searchResults: [],
                sources: []
            };
        }
        // Create retrieval chain
        console.log(" Creating retrieval chain...");
        let chain;
        try {
            chain = await (0, retrieval_1.createRetrievalChain)({
                retriever: vectorStore.asRetriever({ k: 5 }), // Get top 5 most relevant documents
                combineDocsChain,
            });
            console.log(" Retrieval chain created successfully");
        }
        catch (retrievalError) {
            console.error(" Retrieval chain creation failed:", retrievalError);
            return {
                answer: "I encountered an error while setting up the search system. Please try again.",
                searchResults: [],
                sources: []
            };
        }
        // Get answer
        console.log(" Executing search analysis...");
        let result;
        try {
            result = await chain.invoke({
                input: userQuestion,
            });
            console.log(" Analysis completed successfully");
        }
        catch (analysisError) {
            console.error(" Analysis execution failed:", analysisError);
            // Handle specific quota errors
            if (analysisError.message && analysisError.message.includes('429 Too Many Requests')) {
                return {
                    answer: "I've reached the API rate limit for today. Please try again tomorrow or consider upgrading your Google AI plan for higher limits.",
                    searchResults: [],
                    sources: []
                };
            }
            // Handle quota exceeded errors
            if (analysisError.message && analysisError.message.includes('quota')) {
                return {
                    answer: "I've exceeded the daily API quota. Please try again tomorrow or check your Google AI billing settings.",
                    searchResults: [],
                    sources: []
                };
            }
            return {
                answer: "I encountered an error while analyzing the search results. Please try again.",
                searchResults: [],
                sources: []
            };
        }
        // Extract sources from the search results
        const sources = searchResults.map((result) => result.url);
        console.log("Sources:", sources);
        console.log("Returning result");
        return {
            answer: result.answer,
            searchResults,
            sources: [...new Set(sources)] // Remove duplicates
        };
    }
    catch (error) {
        console.error('Web search with AI error:', error);
        return {
            answer: "I encountered an error while searching for information. Please try again.",
            searchResults: [],
            sources: []
        };
    }
};
exports.performWebSearchWithAI = performWebSearchWithAI;
