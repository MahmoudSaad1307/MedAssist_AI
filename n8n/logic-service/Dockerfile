FROM python:3.12-slim
WORKDIR /app
COPY n8n/logic/ /app/n8n/logic/
COPY n8n/logic-service/logic_service.py /app/n8n/logic-service/logic_service.py
EXPOSE 8081
CMD ["python", "/app/n8n/logic-service/logic_service.py"]
