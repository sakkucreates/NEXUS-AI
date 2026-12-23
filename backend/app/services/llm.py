
from langchain_groq import ChatGroq

from app.core.config import GROQ_API_KEY


# Initialize Groq LLMs with bounded timeouts so transient upstream stalls
# return clean FastAPI errors instead of platform 504 timeouts
llm = ChatGroq(
    model="openai/gpt-oss-20b",
    api_key=GROQ_API_KEY,
    temperature=0.3,
    request_timeout=25.0,
    max_retries=1,
)

vision_llm = ChatGroq(
    model="qwen/qwen3.8-27b",
    api_key=GROQ_API_KEY,
    temperature=0.3,
    request_timeout=25.0,
    max_retries=1,
)

reasoning_llm = ChatGroq(
    model="openai/gpt-oss-120b",
    api_key=GROQ_API_KEY,
    temperature=0.3,
    request_timeout=25.0,
    max_retries=1,
)


def resolve_chat_llm(model_name: str, temperature: float) -> ChatGroq:
    """Return a configured ChatGroq client, reusing defaults when unchanged."""
    if model_name == "openai/gpt-oss-20b" and abs(temperature - 0.3) < 1e-6:
        return llm
    if model_name == "openai/gpt-oss-120b" and abs(temperature - 0.3) < 1e-6:
        return reasoning_llm
    if model_name == "qwen/qwen3.8-27b" and abs(temperature - 0.3) < 1e-6:
        return vision_llm
    return ChatGroq(
        model=model_name,
        api_key=GROQ_API_KEY,
        temperature=temperature,
        request_timeout=25.0,
        max_retries=1,
    )
