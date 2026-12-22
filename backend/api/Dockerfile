FROM node:20-alpine

# Чтение фото и сканов, когда Mac Studio не отвечает. Узбекских языков в Alpine нет — берём файлы Tesseract, сверяя сумму
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-osd tesseract-ocr-data-eng tesseract-ocr-data-rus
ADD --checksum=sha256:5bd8a1958b3cee68aa225774b89775f3a510dd2141e7d9eb2b5931adca2624c8 --chmod=644 \
  https://github.com/tesseract-ocr/tessdata_best/raw/main/uzb.traineddata /usr/share/tessdata/uzb.traineddata
ADD --checksum=sha256:13b5f943418d362ed2a445c43777e9244ab70359bcc31a95eb89738ccd6924b1 --chmod=644 \
  https://github.com/tesseract-ocr/tessdata_best/raw/main/uzb_cyrl.traineddata /usr/share/tessdata/uzb_cyrl.traineddata

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY src/ ./src/
COPY data/ ./data/
COPY migrations/ ./migrations/

EXPOSE 3001

# Папка под загрузки. В проде поверх /data монтируется persistent volume Railway;
# контейнер работает как root, чтобы иметь права на запись в этот том
# (том монтируется с владельцем root). UPLOAD_DIR=/data/uploads в env сервиса.
RUN mkdir -p /data/uploads

CMD ["node", "src/server.js"]
