import feedparser
import requests
import ollama
from .base_agent import BaseAgent
from typing import Dict, Any, List
from config import DEFAULT_OLLAMA_MODEL, NEWS_API_KEY

class NewsAgent(BaseAgent):
    """
    News Agent: Aggregates real-time news via open-source RSS feeds and NewsAPI (free tier),
    then uses Ollama to synthesize executive summaries and key takeaways.
    """
    FEEDS = {
        "tech": "https://news.ycombinator.com/rss",
        "general": "http://feeds.bbci.co.uk/news/rss.xml",
        "business": "https://feeds.content.dowjones.io/public/rss/mw_topstories",
        "ai": "https://hnrss.org/frontpage?q=AI+OR+LLM"
    }

    def __init__(self, model_name: str = DEFAULT_OLLAMA_MODEL):
        super().__init__(
            name="news_agent",
            description="Fetches live headlines and produces AI executive briefs using Ollama."
        )
        self.model_name = model_name

    def execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        category = params.get("category", "tech").lower()
        query = params.get("query")
        max_articles = min(int(params.get("max_articles", 5)), 10)

        articles: List[Dict[str, str]] = []

        # If NEWS_API_KEY is available and user asked for specific query
        if NEWS_API_KEY and query:
            try:
                url = f"https://newsapi.org/v2/everything?q={query}&pageSize={max_articles}&apiKey={NEWS_API_KEY}"
                resp = requests.get(url, timeout=10)
                if resp.status_code == 200:
                    data = resp.json()
                    for item in data.get("articles", [])[:max_articles]:
                        articles.append({
                            "title": item.get("title", "No title"),
                            "source": item.get("source", {}).get("name", "NewsAPI"),
                            "link": item.get("url", ""),
                            "description": item.get("description", "")
                        })
            except Exception:
                pass

        # Fallback to zero-cost RSS Feeds
        if not articles:
            feed_url = self.FEEDS.get(category, self.FEEDS["tech"])
            try:
                feed = feedparser.parse(feed_url)
                for entry in feed.entries[:max_articles]:
                    articles.append({
                        "title": entry.get("title", ""),
                        "source": feed_url.split('/')[2],
                        "link": entry.get("link", ""),
                        "description": entry.get("summary", "")[:250]
                    })
            except Exception as e:
                return {"error": f"Failed to fetch RSS news feed: {str(e)}"}

        if not articles:
            return {"error": "No news articles found for specified criteria."}

        # Ollama Summarization
        headlines_text = "\n".join([f"- [{a['title']}] ({a['source']})" for a in articles])
        summary_prompt = (
            f"You are an executive intelligence briefing agent. Summarize the following news headlines into "
            f"3 concise, high-impact bullet points and identify the major theme:\n\n{headlines_text}"
        )

        try:
            resp = ollama.chat(
                model=self.model_name,
                messages=[{"role": "user", "content": summary_prompt}],
                options={"temperature": 0.3}
            )
            executive_summary = resp['message']['content'].strip()
        except Exception as e:
            executive_summary = f"Summary generated without AI: Top story is '{articles[0]['title']}'."

        return {
            "category": category,
            "total_articles": len(articles),
            "articles": articles,
            "executive_summary": executive_summary
        }
