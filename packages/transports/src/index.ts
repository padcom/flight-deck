// Byte streams over real ports and files (Node): UDP, TCP, serial ports, files, and `.tlog` files on disk.
export { UdpStream, bind } from './udp'

export { WsStream, connectWs } from './ws'

export { TcpStream, connect } from './tcp'

export {
  type SerialLines, type SerialPortClass, type SerialPortInfo, type SerialPortLike, SerialStream, listPorts, openSerial,
  preferredPath,
} from './serial'

export { FileSource, FileStream } from './file'

export { TlogFileSink, createTlog, openTlog } from './tlogfile'

export { TcpServerStream, listenTcp } from './tcpServer'
