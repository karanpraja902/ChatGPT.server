"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.expandResearchQuery = exports.analyzePhaseResults = exports.performAdvancedSearch = exports.cancelResearchEndpoint = exports.deepResearchEndpoint = exports.performDeepResearch = void 0;
const express_async_handler_1 = __importDefault(require("express-async-handler"));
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
// Track ongoing research sessions for cancellation
const ongoingResearch = new Map();
// Clean up old research sessions (older than 15 minutes)
setInterval(() => {
    const now = Date.now();
    for (const [id, session] of ongoingResearch.entries()) {
        if (now - session.startTime > 15 * 60 * 1000) { // 15 minutes
            ongoingResearch.delete(id);
        }
    }
}, 5 * 60 * 1000); // Check every 5 minutes
const initializeResearchComponents = () => {
    const googleApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (!googleApiKey) {
        console.error('🔴 GOOGLE_GENERATIVE_AI_API_KEY not found. Deep research will not work.');
        return;
    }
    if (!llm) {
        try {
            llm = new google_genai_1.ChatGoogleGenerativeAI({
                model: "gemini-1.5-pro", // Use Pro for better reasoning
                apiKey: googleApiKey,
                temperature: 0.3, // Lower temperature for more focused research
            });
            console.log('✅ Research LLM initialized successfully');
        }
        catch (error) {
            console.error('🔴 Failed to initialize research LLM:', error);
        }
    }
    if (!embeddings) {
        try {
            embeddings = new google_genai_2.GoogleGenerativeAIEmbeddings({
                modelName: 'text-embedding-004',
                apiKey: googleApiKey,
            });
            console.log('✅ Research embeddings initialized successfully');
        }
        catch (error) {
            console.error('🔴 Failed to initialize research embeddings:', error);
        }
    }
    serpApiKey = process.env.SERPAPI_KEY || '';
    if (!serpApiKey) {
        console.warn('⚠️ SerpAPI key not found. Deep research functionality will be limited.');
    }
};
// Initialize on module load
initializeResearchComponents();
// Query expansion using AI with better error handling
const expandResearchQuery = async (originalQuery, depth) => {
    try {
        const queryCount = 3;
        // depth === 'shallow' ? 3 : depth === 'medium' ? 5 : depth === 'deep' ? 8 : 12;
        // Check if LLM is available
        if (!llm) {
            console.warn('⚠️ LLM not available, using fallback query expansion');
            return generateFallbackQueries(originalQuery, queryCount);
        }
        const expansionPrompt = `You are a research query expansion expert. Given an original research query, generate ${queryCount} expanded and related queries that will help conduct comprehensive research.

Original Query: "${originalQuery}"

Generate queries that:
1. Explore different aspects and angles of the topic
2. Include specific terminology and technical terms
3. Consider historical context and recent developments
4. Look for opposing viewpoints and debates
5. Include practical applications and case studies
6. Consider related fields and interdisciplinary connections

Return only the expanded queries, one per line, without numbering or formatting.`;
        const result = await llm.invoke(expansionPrompt);
        const expandedQueries = result.content
            .split('\n')
            .filter((query) => query.trim().length > 0)
            .map((query) => query.trim())
            .slice(0, queryCount);
        console.log(`🔍 Expanded "${originalQuery}" into ${expandedQueries.length} queries`);
        return expandedQueries;
    }
    catch (error) {
        console.error('❌ Query expansion failed:', error.message || error);
        // Check if it's a quota/rate limit error
        if (error.status === 429 || error.message?.includes('quota') || error.message?.includes('rate limit')) {
            console.warn('⚠️ API quota exceeded, using fallback query expansion');
            const queryCount = depth === 'shallow' ? 3 : depth === 'medium' ? 5 : depth === 'deep' ? 8 : 12;
            return generateFallbackQueries(originalQuery, queryCount);
        }
        return [originalQuery]; // Fallback to original query
    }
};
exports.expandResearchQuery = expandResearchQuery;
// Fallback query generation when AI is not available
const generateFallbackQueries = (originalQuery, count) => {
    const baseQuery = originalQuery.toLowerCase();
    const fallbackQueries = [originalQuery];
    // Generate simple variations based on common research patterns
    const variations = [
        `${originalQuery} overview`,
        `${originalQuery} benefits`,
        `${originalQuery} challenges`,
        `${originalQuery} trends`,
        `${originalQuery} applications`,
        `${originalQuery} future`,
        `${originalQuery} comparison`,
        `${originalQuery} analysis`
    ];
    // Add variations up to the requested count
    for (let i = 1; i < count && i < variations.length; i++) {
        fallbackQueries.push(variations[i]);
    }
    console.log(`🔄 Generated ${fallbackQueries.length} fallback queries for "${originalQuery}"`);
    return fallbackQueries;
};
// Advanced search with multiple strategies
const performAdvancedSearch = async (query) => {
    try {
        if (!serpApiKey) {
            throw new Error('SerpAPI key not configured');
        }
        // Perform multiple search types
        const [generalResults, academicResults, newsResults] = await Promise.allSettled([
            // General web search
            getJson({
                engine: "google",
                q: query,
                api_key: serpApiKey,
                num: 8,
            }),
            // Academic/scholarly search
            getJson({
                engine: "google_scholar",
                q: query,
                api_key: serpApiKey,
                num: 5,
            }),
            // News search for recent developments
            getJson({
                engine: "google",
                q: query,
                api_key: serpApiKey,
                num: 5,
                tbm: "nws", // News search
            })
        ]);
        const allResults = [];
        // Process general results
        if (generalResults.status === 'fulfilled' && generalResults.value.organic_results) {
            generalResults.value.organic_results.forEach((result) => {
                allResults.push({
                    title: result.title || 'No title',
                    snippet: result.snippet || 'No description available',
                    url: result.link || '#',
                    source: 'Google Web Search'
                });
            });
        }
        // Process academic results
        if (academicResults.status === 'fulfilled' && academicResults.value.organic_results) {
            academicResults.value.organic_results.forEach((result) => {
                allResults.push({
                    title: result.title || 'No title',
                    snippet: result.snippet || 'No description available',
                    url: result.link || '#',
                    source: 'Google Scholar'
                });
            });
        }
        // Process news results
        if (newsResults.status === 'fulfilled' && newsResults.value.news_results) {
            newsResults.value.news_results.forEach((result) => {
                allResults.push({
                    title: result.title || 'No title',
                    snippet: result.snippet || 'No description available',
                    url: result.link || '#',
                    source: 'Google News'
                });
            });
        }
        console.log(`🔍 Advanced search for "${query}" returned ${allResults.length} results`);
        return allResults;
    }
    catch (error) {
        console.error('❌ Advanced search failed:', error);
        return [];
    }
};
exports.performAdvancedSearch = performAdvancedSearch;
// Analyze and synthesize research phase results with better error handling
const analyzePhaseResults = async (query, results) => {
    try {
        if (!results.length) {
            return {
                analysis: "No results found for this research phase.",
                keyFindings: [],
                confidence: 0
            };
        }
        // Check if LLM and embeddings are available
        if (!llm || !embeddings) {
            console.warn('⚠️ LLM or embeddings not available, using fallback analysis');
            return generateFallbackAnalysis(query, results);
        }
        // Create documents from search results
        const docs = results.map((result, index) => ({
            pageContent: `${result.title}\n\n${result.snippet}`,
            metadata: {
                title: result.title,
                url: result.url,
                source: result.source
            }
        }));
        // Split documents
        const textSplitter = new textsplitters_1.RecursiveCharacterTextSplitter({
            chunkSize: 1000,
            chunkOverlap: 200,
        });
        const splitDocs = await textSplitter.splitDocuments(docs);
        // Create vector store
        const vectorStore = await memory_1.MemoryVectorStore.fromDocuments(splitDocs, embeddings);
        // Analysis prompt
        const analysisPrompt = prompts_1.ChatPromptTemplate.fromMessages([
            [
                "system",
                `You are an expert research analyst. Analyze the provided search results for the research query and provide:

1. A comprehensive analysis of the information found (2-3 paragraphs)
2. Key findings and insights (3-5 bullet points)
3. A confidence score (0-100) based on the quality and consistency of sources

Guidelines:
- Focus on factual information and evidence
- Identify patterns and trends
- Note any conflicting information
- Assess the credibility of sources
- Highlight the most important insights

Context from search results: {context}`
            ],
            ["human", "Research Query: {input}\n\nPlease analyze these search results and provide the analysis, key findings, and confidence score."],
        ]);
        // Create analysis chain
        const combineDocsChain = await (0, combine_documents_1.createStuffDocumentsChain)({
            llm,
            prompt: analysisPrompt,
        });
        const chain = await (0, retrieval_1.createRetrievalChain)({
            retriever: vectorStore.asRetriever({ k: 8 }),
            combineDocsChain,
        });
        const result = await chain.invoke({
            input: query,
        });
        // Parse the result to extract analysis, findings, and confidence
        const analysisText = result.answer;
        // Extract key findings (look for bullet points or numbered lists)
        const findingsRegex = /(?:•|\*|-|\d+\.)\s*([^\n•\*\-\d]+)/g;
        const findings = [];
        let match;
        while ((match = findingsRegex.exec(analysisText)) !== null) {
            const finding = match[1].trim();
            if (finding.length > 10) { // Filter out very short findings
                findings.push(finding);
            }
        }
        // Extract confidence score (look for percentage or score)
        const confidenceRegex = /confidence.*?(\d+)%?/i;
        const confidenceMatch = analysisText.match(confidenceRegex);
        const confidence = confidenceMatch ? parseInt(confidenceMatch[1]) : 75; // Default confidence
        return {
            analysis: analysisText,
            keyFindings: findings.slice(0, 5), // Limit to 5 findings
            confidence: Math.min(100, Math.max(0, confidence))
        };
    }
    catch (error) {
        console.error('❌ Phase analysis failed:', error.message || error);
        // Check if it's a quota/rate limit error
        if (error.status === 429 || error.message?.includes('quota') || error.message?.includes('rate limit')) {
            console.warn('⚠️ API quota exceeded, using fallback analysis');
            return generateFallbackAnalysis(query, results);
        }
        return {
            analysis: "Analysis failed due to technical error.",
            keyFindings: [],
            confidence: 0
        };
    }
};
exports.analyzePhaseResults = analyzePhaseResults;
// Fallback analysis when AI is not available
const generateFallbackAnalysis = (query, results) => {
    const analysis = `Based on the search results for "${query}", I found ${results.length} relevant sources. The search covered various aspects of the topic including ${results.slice(0, 3).map(r => r.title).join(', ')}. While I cannot provide a detailed AI analysis due to API limitations, the search results contain valuable information that can be explored further.`;
    const keyFindings = results.slice(0, 5).map((result, index) => `${result.title}: ${result.snippet.substring(0, 100)}...`);
    const confidence = Math.min(85, 60 + (results.length * 3)); // Base confidence with bonus for more results
    console.log(`🔄 Generated fallback analysis for "${query}" with ${results.length} results`);
    return {
        analysis,
        keyFindings,
        confidence: Math.min(100, Math.max(0, confidence))
    };
};
// Fallback synthesis when AI is not available
const generateFallbackSynthesis = (originalQuery, phases, allSources) => {
    const totalFindings = phases.flatMap(phase => phase.keyFindings);
    const avgConfidence = phases.reduce((sum, phase) => sum + phase.confidence, 0) / phases.length;
    const synthesis = `# Research Synthesis: ${originalQuery}

## Executive Summary

Based on the research conducted across ${phases.length} phases, I analyzed ${allSources.length} sources related to "${originalQuery}". The research covered multiple aspects of the topic and gathered comprehensive information from various sources including academic papers, news articles, and web content.

While detailed AI analysis is currently unavailable due to API limitations, the research successfully collected valuable data that provides insights into the topic. The search results show consistent patterns and multiple perspectives on the subject matter.

## Key Insights

${totalFindings.slice(0, 8).map((finding, i) => `${i + 1}. ${finding}`).join('\n')}

## Research Quality

- **Sources Analyzed**: ${allSources.length} sources
- **Research Phases**: ${phases.length} comprehensive phases
- **Average Confidence**: ${Math.round(avgConfidence)}%
- **Coverage**: Multiple search engines and academic sources

## Recommendations

1. Review the detailed source links provided below for deeper insights
2. Consider the varying perspectives presented in the research results
3. Cross-reference information from multiple sources for accuracy
4. Explore the academic sources for more detailed technical information

*Note: This synthesis was generated using fallback methods due to API limitations. The underlying research data remains comprehensive and valuable.*`;
    console.log(`🔄 Generated fallback synthesis for "${originalQuery}" with ${phases.length} phases and ${allSources.length} sources`);
    return synthesis;
};
// Format research summary as markdown
const formatResearchSummary = (result) => {
    try {
        const researchSummary = `# Deep Research Results: ${result.originalQuery}

## Executive Summary
${result.synthesis.summary}

## Key Insights
${result.synthesis.keyInsights.map((insight, i) => `${i + 1}. ${insight}`).join('\n')}

${result.synthesis.recommendations ? `## Recommendations
${result.synthesis.recommendations.map((rec, i) => `${i + 1}. ${rec}`).join('\n')}` : ''}

${result.synthesis.contradictions ? `## Contradictions Found
${result.synthesis.contradictions.map((contra, i) => `${i + 1}. ${contra}`).join('\n')}` : ''}

${result.synthesis.gaps ? `## Research Gaps
${result.synthesis.gaps.map((gap, i) => `${i + 1}. ${gap}`).join('\n')}` : ''}

## Research Phases
${result.phases.map((phase, i) => `**${phase.phase}**
Query: ${phase.query}
Confidence: ${phase.confidence}%
Key Findings: ${phase.keyFindings.join('; ')}`).join('\n\n')}

## Top Sources
${result.sources.slice(0, 10).map((source, i) => `${i + 1}. [${source.title}](${source.url}) (Credibility: ${Math.round(source.credibility * 100)}%)`).join('\n')}

## Research Metadata
- **Sources Analyzed:** ${result.metadata.totalSources}
- **Research Duration:** ${Math.round(result.metadata.researchDuration / 1000)}s
- **Confidence Score:** ${result.metadata.confidenceScore}%
- **Completeness:** ${result.metadata.completeness}%

---
*This research was conducted using AI-powered deep research across ${result.phases.length} research phases.*`;
        return researchSummary;
    }
    catch (error) {
        console.error('❌ Failed to format research summary:', error);
        return `# Deep Research Results: ${result.originalQuery}\n\nError formatting research summary. Please see raw data.`;
    }
};
// Main deep research function
const performDeepResearch = async (researchQuery, executionId) => {
    const startTime = Date.now();
    const researchId = executionId || `research_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    console.log(`🔬 Starting deep research: ${researchQuery.originalQuery}`);
    console.log(`📊 Research depth: ${researchQuery.researchDepth}`);
    console.log(`🆔 Research ID: ${researchId}`);
    // Create abort controller for this research session
    const abortController = new AbortController();
    // Register this research session
    ongoingResearch.set(researchId, {
        abortController,
        startTime,
        query: researchQuery.originalQuery
    });
    // Set a timeout for the entire research process (10 minutes)
    const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
            abortController.abort();
            ongoingResearch.delete(researchId);
            reject(new Error('Research timeout: The research process took too long and was cancelled.'));
        }, 10 * 60 * 1000); // 10 minutes
    });
    try {
        // Race between the research and timeout
        const result = await Promise.race([
            performResearchWithTimeout(researchQuery, startTime, researchId, abortController.signal),
            timeoutPromise
        ]);
        // Clean up on successful completion
        ongoingResearch.delete(researchId);
        return result;
    }
    catch (error) {
        console.error('❌ Deep research failed:', error);
        // Clean up on error
        ongoingResearch.delete(researchId);
        // Check if it was aborted
        if (error.name === 'AbortError' || abortController.signal.aborted) {
            throw new Error('Research was cancelled by user.');
        }
        throw error;
    }
};
exports.performDeepResearch = performDeepResearch;
// Internal research function with timeout handling
const performResearchWithTimeout = async (researchQuery, startTime, executionId, abortSignal) => {
    try {
        // Check if already aborted
        if (abortSignal.aborted) {
            throw new Error('Research was cancelled.');
        }
        // Step 1: Expand the research query
        const expandedQueries = await expandResearchQuery(researchQuery.originalQuery, researchQuery.researchDepth);
        // Step 2: Execute research phases
        const phases = [];
        const allSources = [];
        for (let i = 0; i < expandedQueries.length; i++) {
            // Check if research was cancelled
            if (abortSignal.aborted) {
                throw new Error('Research was cancelled.');
            }
            const query = expandedQueries[i];
            console.log(`🔍 Research Phase ${i + 1}/${expandedQueries.length}: ${query}`);
            // Perform advanced search
            const searchResults = await performAdvancedSearch(query);
            // Check again after search
            if (abortSignal.aborted) {
                throw new Error('Research was cancelled.');
            }
            // Analyze results
            const analysis = await analyzePhaseResults(query, searchResults);
            // Create research phase
            const phase = {
                phase: `Phase ${i + 1}: ${query.substring(0, 50)}...`,
                query,
                results: searchResults,
                analysis: analysis.analysis,
                keyFindings: analysis.keyFindings,
                confidence: analysis.confidence
            };
            phases.push(phase);
            // Collect sources
            searchResults.forEach(result => {
                if (!allSources.find(s => s.url === result.url)) {
                    allSources.push({
                        url: result.url,
                        title: result.title,
                        relevance: Math.random() * 0.3 + 0.7, // TODO: Implement proper relevance scoring
                        credibility: result.source.includes('Scholar') ? 0.9 : result.source.includes('News') ? 0.7 : 0.6,
                        dateAccessed: new Date().toISOString()
                    });
                }
            });
            // Add delay to respect rate limits
            if (i < expandedQueries.length - 1) {
                await new Promise(resolve => setTimeout(resolve, 2000));
            }
        }
        // Step 3: Synthesize all findings
        console.log(`🧠 Synthesizing findings from ${phases.length} research phases`);
        const allFindings = phases.flatMap(phase => phase.keyFindings);
        const allAnalyses = phases.map(phase => phase.analysis).join('\n\n');
        let synthesisText;
        try {
            // Check if LLM is available
            if (!llm) {
                console.warn('⚠️ LLM not available, using fallback synthesis');
                synthesisText = generateFallbackSynthesis(researchQuery.originalQuery, phases, allSources);
            }
            else {
                const synthesisPrompt = `You are a senior research analyst tasked with synthesizing comprehensive research findings.

Original Research Question: "${researchQuery.originalQuery}"

Research Phases Completed: ${phases.length}
Total Sources Analyzed: ${allSources.length}

Combined Research Findings:
${allAnalyses}

All Key Findings:
${allFindings.map((finding, i) => `${i + 1}. ${finding}`).join('\n')}

Please provide a comprehensive synthesis that includes:

1. **EXECUTIVE SUMMARY** (2-3 paragraphs): A clear, concise summary of what was found

2. **KEY INSIGHTS** (5-8 bullet points): The most important discoveries and conclusions

3. **CONTRADICTIONS** (if any): Any conflicting information found across sources

4. **RESEARCH GAPS** (if any): Areas where information was limited or unavailable

5. **RECOMMENDATIONS** (3-5 points): Actionable next steps or areas for further investigation

Format your response clearly with headers and bullet points. Focus on providing value and actionable insights.`;
                const synthesisResult = await llm.invoke(synthesisPrompt);
                synthesisText = synthesisResult.content;
            }
        }
        catch (error) {
            console.error('❌ Synthesis failed:', error.message || error);
            // Check if it's a quota/rate limit error
            if (error.status === 429 || error.message?.includes('quota') || error.message?.includes('rate limit')) {
                console.warn('⚠️ API quota exceeded, using fallback synthesis');
                synthesisText = generateFallbackSynthesis(researchQuery.originalQuery, phases, allSources);
            }
            else {
                synthesisText = generateFallbackSynthesis(researchQuery.originalQuery, phases, allSources);
            }
        }
        // Parse synthesis into structured format
        const sections = {
            summary: '',
            keyInsights: [],
            contradictions: [],
            gaps: [],
            recommendations: []
        };
        // Simple parsing logic
        const lines = synthesisText.split('\n');
        let currentSection = '';
        for (const line of lines) {
            const trimmedLine = line.trim();
            if (trimmedLine.includes('EXECUTIVE SUMMARY') || trimmedLine.includes('SUMMARY')) {
                currentSection = 'summary';
                continue;
            }
            else if (trimmedLine.includes('KEY INSIGHTS') || trimmedLine.includes('INSIGHTS')) {
                currentSection = 'keyInsights';
                continue;
            }
            else if (trimmedLine.includes('CONTRADICTIONS')) {
                currentSection = 'contradictions';
                continue;
            }
            else if (trimmedLine.includes('RESEARCH GAPS') || trimmedLine.includes('GAPS')) {
                currentSection = 'gaps';
                continue;
            }
            else if (trimmedLine.includes('RECOMMENDATIONS')) {
                currentSection = 'recommendations';
                continue;
            }
            if (trimmedLine && !trimmedLine.startsWith('#')) {
                if (currentSection === 'summary') {
                    sections.summary += trimmedLine + ' ';
                }
                else if (currentSection && trimmedLine.match(/^[•\*\-\d]/)) {
                    const cleanLine = trimmedLine.replace(/^[•\*\-\d\.]\s*/, '');
                    sections[currentSection].push(cleanLine);
                }
            }
        }
        // Calculate metadata
        const avgConfidence = phases.reduce((sum, phase) => sum + phase.confidence, 0) / phases.length;
        const completeness = Math.min(100, (allSources.length / (expandedQueries.length * 3)) * 100);
        const researchResult = {
            originalQuery: researchQuery.originalQuery,
            executionId,
            phases,
            synthesis: {
                summary: sections.summary.trim() || synthesisText.substring(0, 500) + '...',
                keyInsights: sections.keyInsights.length > 0 ? sections.keyInsights : allFindings.slice(0, 8),
                contradictions: sections.contradictions.length > 0 ? sections.contradictions : undefined,
                gaps: sections.gaps.length > 0 ? sections.gaps : undefined,
                recommendations: sections.recommendations.length > 0 ? sections.recommendations : undefined,
            },
            sources: allSources.sort((a, b) => (b.relevance * b.credibility) - (a.relevance * a.credibility)),
            metadata: {
                totalSources: allSources.length,
                researchDuration: Date.now() - startTime,
                confidenceScore: Math.round(avgConfidence),
                completeness: Math.round(completeness)
            }
        };
        // Format the research summary
        const formattedSummary = formatResearchSummary(researchResult);
        const finalResult = {
            ...researchResult,
            formattedSummary
        };
        console.log(`✅ Deep research completed in ${finalResult.metadata.researchDuration}ms`);
        console.log(`📊 Results: ${allSources.length} sources, ${phases.length} phases, ${avgConfidence.toFixed(1)}% confidence`);
        return finalResult;
    }
    catch (error) {
        console.error('❌ Deep research failed:', error);
        throw error;
    }
};
// API endpoint for deep research
exports.deepResearchEndpoint = (0, express_async_handler_1.default)(async (req, res) => {
    try {
        const { query, depth = 'medium', domains, timeframe, language = 'en', executionId } = req.body;
        if (!query || typeof query !== 'string' || query.trim().length === 0) {
            res.status(400).json({
                success: false,
                error: 'Research query is required and must be a non-empty string'
            });
            return;
        }
        if (!['shallow', 'medium', 'deep', 'comprehensive'].includes(depth)) {
            res.status(400).json({
                success: false,
                error: 'Research depth must be one of: shallow, medium, deep, comprehensive'
            });
            return;
        }
        const researchQuery = {
            originalQuery: query.trim(),
            expandedQueries: [], // Will be populated by the research function
            researchDepth: depth,
            domains: domains || [],
            timeframe: timeframe || undefined,
            language
        };
        console.log(`🔬 Received deep research request: "${researchQuery.originalQuery}" (${depth})`);
        const result = await (0, exports.performDeepResearch)(researchQuery, executionId);
        res.status(200).json({
            success: true,
            data: result
        });
    }
    catch (error) {
        console.error('❌ Deep research endpoint error:', error);
        // Check if it was cancelled
        if (error.message?.includes('cancelled')) {
            res.status(200).json({
                success: false,
                error: 'Research was cancelled',
                cancelled: true,
                timestamp: new Date().toISOString()
            });
            return;
        }
        res.status(500).json({
            success: false,
            error: 'Deep research failed',
            details: error.message,
            timestamp: new Date().toISOString()
        });
    }
});
// API endpoint to cancel ongoing research
exports.cancelResearchEndpoint = (0, express_async_handler_1.default)(async (req, res) => {
    try {
        const { executionId } = req.body;
        if (!executionId) {
            res.status(400).json({
                success: false,
                error: 'Execution ID is required to cancel research'
            });
            return;
        }
        const researchSession = ongoingResearch.get(executionId);
        if (!researchSession) {
            res.status(404).json({
                success: false,
                error: 'Research session not found or already completed'
            });
            return;
        }
        // Abort the research
        researchSession.abortController.abort();
        ongoingResearch.delete(executionId);
        console.log(`🛑 Research cancelled: ${executionId}`);
        res.status(200).json({
            success: true,
            message: 'Research cancelled successfully',
            executionId
        });
    }
    catch (error) {
        console.error('❌ Cancel research endpoint error:', error);
        res.status(500).json({
            success: false,
            error: 'Failed to cancel research',
            details: error.message,
            timestamp: new Date().toISOString()
        });
    }
});
