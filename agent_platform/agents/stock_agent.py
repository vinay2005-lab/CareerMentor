import yfinance as yf
import ollama
from .base_agent import BaseAgent
from typing import Dict, Any
from config import DEFAULT_OLLAMA_MODEL

class StockAgent(BaseAgent):
    """
    Stock Agent: Leverages open-source Yahoo Finance (yfinance) to retrieve real-time market quotes,
    valuation metrics, historical trends, and synthesizes technical commentary with Ollama.
    """
    def __init__(self, model_name: str = DEFAULT_OLLAMA_MODEL):
        super().__init__(
            name="stock_agent",
            description="Fetches live market data, price swings, valuation, and generates stock analysis."
        )
        self.model_name = model_name

    def execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        symbol = str(params.get("symbol", "AAPL")).upper().strip()
        period = params.get("period", "5d")

        try:
            ticker = yf.Ticker(symbol)
            info = ticker.fast_info
            hist = ticker.history(period=period)

            if hist.empty:
                return {"error": f"No market data found for ticker symbol '{symbol}'."}

            current_price = getattr(info, "last_price", None)
            if current_price is None or current_price == 0:
                current_price = float(hist['Close'].iloc[-1])

            prev_close = getattr(info, "previous_close", None)
            if prev_close is None or prev_close == 0:
                prev_close = float(hist['Close'].iloc[-2]) if len(hist) > 1 else current_price

            change_pct = ((current_price - prev_close) / prev_close) * 100 if prev_close else 0.0

            high_52 = getattr(info, "year_high", None) or float(hist['High'].max())
            low_52 = getattr(info, "year_low", None) or float(hist['Low'].min())
            volume = getattr(info, "last_volume", 0)

            # Generate concise AI commentary
            ai_commentary = ""
            try:
                prompt = (
                    f"Briefly comment on ticker {symbol}: Price is ${current_price:.2f} (change: {change_pct:+.2f}%). "
                    f"52-Week Range is ${low_52:.2f} - ${high_52:.2f}. Provide 2 sentences of high-level trend analysis."
                )
                ai_resp = ollama.chat(
                    model=self.model_name,
                    messages=[{"role": "user", "content": prompt}],
                    options={"temperature": 0.2}
                )
                ai_commentary = ai_resp['message']['content'].strip()
            except Exception:
                ai_commentary = f"{symbol} is currently trading at ${current_price:.2f} with a {change_pct:+.2f}% daily shift."

            return {
                "symbol": symbol,
                "currency": getattr(info, "currency", "USD"),
                "current_price": round(float(current_price), 2),
                "daily_change_pct": f"{change_pct:+.2f}%",
                "previous_close": round(float(prev_close), 2),
                "52_week_high": round(float(high_52), 2),
                "52_week_low": round(float(low_52), 2),
                "volume": int(volume),
                "ai_commentary": ai_commentary
            }
        except Exception as e:
            return {"error": f"Failed to retrieve stock data for '{symbol}': {str(e)}"}
