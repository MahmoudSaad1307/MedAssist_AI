FROM python:3.12-slim
WORKDIR /app/MedAssist_AI
COPY scripts/ocr-fixtures/ /app/MedAssist_AI/scripts/ocr-fixtures/
COPY n8n/samples/ /app/MedAssist_AI/n8n/samples/
COPY n8n/mock-gateway/fixtures/ /app/MedAssist_AI/n8n/mock-gateway/fixtures/
COPY n8n/fixtures/ /app/MedAssist_AI/n8n/fixtures/
COPY n8n/mock-gateway/mock_gateway.py /app/MedAssist_AI/n8n/mock-gateway/mock_gateway.py
EXPOSE 8082
CMD ["python", "/app/MedAssist_AI/n8n/mock-gateway/mock_gateway.py"]
