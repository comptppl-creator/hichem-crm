# Prépare un espace réseau neuf (lancé par paralleles.mjs sous `unshare --net`), puis exécute la commande.
# loopback : émulateurs et serveurs de test, avec les ports d'origine. Paire « veth » : sans elle,
# Chromium se croit hors ligne (navigator.onLine = false). Rien n'est routé vers l'extérieur.
import fcntl, os, socket, struct, sys

def attr(t, v):
    n = 4 + len(v)
    return struct.pack('HH', n, t) + v + b'\0' * (-n % 4)

def netlink(type_, corps, drapeaux):
    s = socket.socket(socket.AF_NETLINK, socket.SOCK_RAW, 0)
    s.send(struct.pack('IHHII', 16 + len(corps), type_, 1 | 4 | drapeaux, 1, 0) + corps)
    erreur = struct.unpack('i', s.recv(4096)[16:20])[0]
    if erreur:
        raise OSError(-erreur, os.strerror(-erreur))

def activer(nom):
    s = socket.socket()
    etat = struct.unpack('16sh', fcntl.ioctl(s, 0x8913, struct.pack('16sh', nom, 0)))[1]
    fcntl.ioctl(s, 0x8914, struct.pack('16sh', nom, etat | 1))

activer(b'lo')
info = struct.pack('BxHiII', 0, 0, 0, 0, 0)
# RTM_NEWLINK (16) : paire veth d0 <-> d1 (le module « dummy » manque sur certaines machines)
pair = attr(1, info + attr(3, b'd1\0'))
netlink(16, info + attr(3, b'd0\0') + attr(18, attr(1, b'veth') + attr(2, pair)), 0x400 | 0x200)
# RTM_NEWADDR (20) : 10.255.0.1/24
ip = socket.inet_aton('10.255.0.1')
netlink(20, struct.pack('BBBBi', socket.AF_INET, 24, 0, 0, socket.if_nametoindex('d0')) + attr(2, ip) + attr(1, ip), 0x400 | 0x200)
activer(b'd0')
activer(b'd1')
os.execvp(sys.argv[1], sys.argv[1:])
