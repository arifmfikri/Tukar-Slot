import app from './index.js'

const port = Number(process.env.PORT ?? '3003')
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT API tidak valid.')
app.listen(port, '127.0.0.1', () => console.log('API TukarSlot aktif pada 127.0.0.1:' + port))
