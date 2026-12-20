import re
import requests

API_URL = "https://debate-parental-donated-serial.trycloudflare.com/generate"


def generate_answer(system_prompt, history, context, question):

    payload = {
        "system_prompt": system_prompt,
        "history": history,
        "context": context,
        "question": question
    }   
    response = requests.post(
        API_URL,
        json=payload,
        timeout=110
    )   
    response.raise_for_status() 
    return response.json()["answer"]
