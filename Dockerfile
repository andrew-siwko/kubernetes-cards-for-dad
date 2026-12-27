FROM nginx:alpine
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY index.html manifest.webmanifest sw.js /usr/share/nginx/html/
COPY css /usr/share/nginx/html/css
COPY js /usr/share/nginx/html/js
COPY icons /usr/share/nginx/html/icons
# Stamp the build with a hash of its files: installed copies use it to notice a new version.
RUN cd /usr/share/nginx/html \
 && BUILD=$(find index.html manifest.webmanifest sw.js css js icons -type f | sort | xargs cat | md5sum | cut -c1-12) \
 && sed -i "s/__BUILD__/$BUILD/" sw.js /etc/nginx/conf.d/default.conf
EXPOSE 80
