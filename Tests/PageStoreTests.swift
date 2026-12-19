import Foundation

@main
struct PageStoreTests {
    typealias Row = [String: Any]
    static func text(_ object: Any) throws -> String {
        String(decoding:try JSONSerialization.data(withJSONObject:object,options:[.sortedKeys]),as:UTF8.self)
    }
    static func expectReject(_ change: () throws -> Void) {
        do { try change(); fatalError("Invalid page was accepted") } catch {}
    }
    static func main() throws {
        let fs = FileManager.default, root=fs.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fs.removeItem(at:root) }
        let db = Storage(directory:root), store = PageStore(directory:root)
        let user=UUID().uuidString, d=UUID().uuidString, other=UUID().uuidString, page=UUID().uuidString
        let raw:Row=["id":d,"name":"传感器","x":[10,11],"series":[["name":"温度","unit":"°C","values":[10,11]]]]
        let second=UUID().uuidString, external=UUID().uuidString
        let humidity:Row=["id":second,"name":"湿度计","x":[11,10],"series":[["name":"湿度","unit":"%","values":[71,76]]]]
        var foreign=raw
        foreign["id"]=external
        let initial:Row=["active":user,"version":1,"projects":[["id":user,"name":"测试","datasets":[raw,humidity]],
                                                                ["id":other,"name":"乙","datasets":[foreign]]]]
        _=try db.load()
        try db.seed(text(initial))
        let url=root.appendingPathComponent("dashboard.json")
        let before=try Data(contentsOf:url)
        let card:Row=["id":UUID().uuidString,"kind":"chart","x":0,"y":0,"w":6,"h":13,"lock":false,
                      "mute":false,"title":"曲线","icon":"auto","frame":"plain","align":"left","size":16,
                      "color":0,"dataId":d,"range":0,"indices":[0],"type":"aurora",
                      "paint":"bright","legend":true,"glow":false,"motion":true,"labels":true]
        func merge(_ a:Row,_ b:Row)->Row{a.merging(b){_,v in v}}
        let neighbour=merge(card,["id":UUID().uuidString,"x":6])
        let sheet:Row=["id":page,"name":"一","skin":"court","font":"song","gap":14,"radius":12,
                       "step":24,"texture":"silk","colors":["card":"#ffffff"],"items":[card,neighbour]]
        func layout(with fields:Row=[:],project:String?=nil) -> Row {
            ["version":1,"projectId":project ?? user,"home":true,
             "published":["active":page,"pages":[merge(sheet,fields)]],"draft":NSNull()]
        }
        func write(_ value:Row,project:String?=nil) throws {
            try store.save(project:project ?? user,text:text(value),catalog:db.pageCatalog)
        }
        let empty = try store.load(catalog:db.pageCatalog)
        precondition(empty.isEmpty)
        try write(layout())
        let loaded = try store.load(catalog:db.pageCatalog)
        let encoded = try text(layout())
        precondition(loaded[user]?["text"] as? String == encoded)
        for value: Row in [["series":[1]],["values":[1,2]],["rows":[["日期",9]]],["indices":[1]],
                           ["dataId":other],["indices":[false]],["indices":[0,0]],["type":"html"],
                           ["html":"<b>1</b>"],["css":"position:fixed"],["text":"覆盖测量值"],
                           ["lock":0],["x":-1],["h":2],["w":15],["panel":1]] {
            expectReject {try write(layout(with:["items":[merge(card,value)]]))}
        }
        expectReject {try write(layout(with:["items":[card,merge(neighbour,["x":4])]]))}
        expectReject {try write(layout(with:["colors":["card":"url(https://invalid.example)"]]))}
        expectReject {try write(layout(with:["colors":["values":"#123456"]]))}
        expectReject {try write(merge(layout(),["datasets":[raw]]))}
        expectReject {try write(merge(layout(),["draft":raw]))}
        expectReject {try write(layout(),project:other)}
        expectReject {try write(layout(project:other),project:other)}
        expectReject {try write(layout(),project:"../dashboard")}
        let link = card.filter { !["type","paint","legend","glow","motion","labels"].contains($0.key) }
        for extra:Row in [["kind":"stat","method":"mean"],["kind":"rank","order":"low"],["kind":"profile"],
                          ["kind":"breakdown","method":"coverage"]] {
            let derived = merge(link, extra)
            try write(layout(with:["items":[derived]]))
            for change:Row in [["values":[99]],["value":12],["range":1],["formula":"42"],
                               ["method":"custom"],["order":"custom"],["dataId":other],["indices":[1]]] {
                expectReject {try write(layout(with:["items":[merge(derived,change)]]))}
            }
        }
        let plain = link.filter { !["dataId","indices","range"].contains($0.key) }
        let first:Row=["dataId":d,"index":-1], xAxis:Row=["dataId":d,"index":0]
        let yAxis:Row=["dataId":second,"index":0]
        let xy=merge(plain,["kind":"xy","axes":[xAxis,yAxis],"mode":"scatter","range":0])
        func xyLayout(_ changes:Row = [:]) -> Row {
            layout(with:["items":[merge(xy,changes),neighbour]])
        }
        try write(xyLayout(["axes":[first,xAxis],"mode":"path","w":3,"h":9,"range":100000]))
        try write(xyLayout(["axes":[xAxis,first],"range":1]))
        try write(xyLayout(["axes":[yAxis,xAxis],"mode":"density"]))
        try write(xyLayout())
        for change:Row in [["axes":[]],["axes":[first]],["axes":[first,xAxis,yAxis]],["axes":[xAxis,xAxis]],
                           ["mode":"html"],["mode":false],["range":false],["range":-1],["range":100001],
                           ["dataId":d],["indices":[0]],["points":[[3,4]]],["formula":"42"],["values":[11]],
                           ["w":2],["h":8]] {
            expectReject {try write(xyLayout(change))}
        }
        for bad:Row in [["index":0],["dataId":d],["dataId":external,"index":0],["dataId":other,"index":0],
                        ["dataId":d,"index":false],["dataId":d,"index":-2],["dataId":d,"index":1],
                        ["dataId":d,"index":0.5],["dataId":d,"index":"0"],merge(xAxis,["value":17]),
                        merge(xAxis,["unit":"%"]),merge(xAxis,["values":[1,2]])] {
            expectReject {try write(xyLayout(["axes":[bad,yAxis]]))}
            expectReject {try write(xyLayout(["axes":[yAxis,bad]]))}
        }
        let kept=try store.load(catalog:db.pageCatalog)
        let xyText=try text(xyLayout())
        precondition(kept[user]?["text"] as? String == xyText)
        try write(layout())
        let favorite:Row=["dataId":d,"skin":"court","kind":"measure","indices":[0]]
        let many: PageStore.Catalog = [user: [d: .init(columns:21, panels:[], groups:[])]]
        // The 20-line display cap must not limit which source columns can be paired.
        let wide=xyLayout(["axes":[xAxis,merge(xAxis,["index":20])]])
        try store.save(project:user,text:text(wide),catalog:many)
        expectReject {
            let tooFar=xyLayout(["axes":[xAxis,merge(xAxis,["index":21])]])
            try store.save(project:user,text:text(tooFar),catalog:many)
        }
        func saveMany(_ indices:[Int], _ key:String = "color-20", smart:[Int]? = nil) throws {
            let large = layout(with:["items":[merge(card,["indices":indices])],"colors":[key:"#437179"]])
            let record = merge(large,["smart":merge(favorite,["indices":smart ?? indices])])
            try store.save(project:user, text:text(record), catalog:many)
        }
        try saveMany(Array(1...20))
        expectReject { try saveMany(Array(0...20), smart:[0]) }
        expectReject { try saveMany([0], smart:Array(0...20)) }
        expectReject { try saveMany(Array(0..<20), "color-21") }
        expectReject { try saveMany(Array(0..<19)+[0]) }
        // The page file can contain structural references only. Even a valid
        // column in this dataset must belong to the referenced producer group.
        let source: Storage.PageSource = .init(columns: 21, panels: ["trend","bars"],
                                               groups: [[Set(0..<20), [20]], []])
        let catalog: PageStore.Catalog = [user: [d:source]]
        let ref: Row = ["dataId":d, "panel":0, "group":0, "indices":[3,1,7]]
        let options: Row = ["refs":[ref], "format":"cards", "columns":0, "details":true,
                            "samples":true, "fit":true, "baseline":"mean", "window":7, "mute":false]
        let comparison = merge(plain, ["kind":"comparison"])
        func compare(_ extra:Row, _ board:Bool = false, _ managed:Bool = true) throws {
            let item = merge(comparison,merge(options,extra))
            var page:Row = ["items":[item]]
            if managed {page["managed"] = true}
            let value = board ? merge(layout(),["boardComparison":merge(options,extra)]) : layout(with:page)
            try store.save(project:user,text:text(value),catalog:catalog)
        }
        try compare([:])
        let ordinary = merge(ref,["panel":-1,"group":1,"indices":[20]])
        func tableComparison(_ ref:Row) throws {
            let tile = merge(merge(comparison,options),["refs":[ref]])
            let doc = layout(with:["managed":true,"items":[tile]])
            try store.save(project:user,text:text(doc),catalog:many)
        }
        try tableComparison(ordinary)
        expectReject {try tableComparison(merge(ordinary,["indices":[19]]))}
        expectReject {try tableComparison(merge(ordinary,["panel":-2]))}
        expectReject {try compare(["refs":[ordinary]])}
        try compare(["refs":NSNull()])
        try compare(["refs":[merge(ref,["indices":Array((0..<20).reversed())])]],true)
        expectReject {try compare([:],false,false)}
        for board in [true,false] {
            for change:Row in [["refs":[]],["refs":[ref,ref]],["format":"html"],["columns":true],
                               ["columns":7],["details":1],["samples":"yes"],["window":0],["window":100001],
                               ["baseline":"manual"],["value":3],["values":[2]],["fit":1],["html":"<svg>"]] {
                expectReject {try compare(change,board)}
            }
            for change:Row in [["dataId":other],["panel":1],["group":2],["indices":[20]],["indices":[]],
                               ["indices":[1,1]],["indices":[false]],["indices":[12.25]],["group":false],
                               ["data":[1]],["samples":999],["cells":[[1]]],["label":"伪造"]] {
                expectReject {try compare(["refs":[merge(ref,change)]],board)}
            }
        }
        try write(merge(layout(),["smart":favorite]))
        for altered:Row in [["dataId":other],["kind":"html"],["skin":"abc"],["indices":[0,1]],["values":[12]]] {
            expectReject {try write(merge(layout(),["smart":merge(favorite,altered)]))}
        }
        try write(layout())
        try write(layout(with:["name":"二"]))
        let folder=root.appendingPathComponent("页面")
        let file=folder.appendingPathComponent(user.lowercased()+".json")
        try Data("broken".utf8).write(to:file)
        let recovered=try store.load(catalog:db.pageCatalog)
        precondition(recovered[user]?["recovered"] as? Bool == true && recovered[user]?["text"] as? String == encoded)
        try write(layout(with:["name":"三"]))
        try fs.removeItem(at:file)
        try fs.createSymbolicLink(at:file,withDestinationURL:url)
        expectReject {try write(layout())}
        try fs.removeItem(at:folder)
        try fs.createSymbolicLink(at:folder,withDestinationURL:root)
        expectReject {try write(layout())}
        let after=try Data(contentsOf:url)
        precondition(before==after)
        precondition(!fs.fileExists(atPath:root.appendingPathComponent("dashboard.previous.json").path))
        print("页面独立保存、二维图跨表引用、属性白名单、重叠、备份、路径保护通过")
    }
}
