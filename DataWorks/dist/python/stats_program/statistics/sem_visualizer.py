from stats_program.base_visualizer import BaseVisualizer


class SEMVisualizer(BaseVisualizer):
    analysis_name = '共分散構造分析'

    def _create_plots(self):
        return [('パス図（標準化推定値・破線は共分散）', self._paths)]

    def _paths(self, ax, color):
        from matplotlib.patches import Ellipse, FancyBboxPatch, FancyArrowPatch
        import textwrap
        model = self.analysis.model
        edges = self.analysis.plot_edges
        levels = {a:0 for a in model.names}
        for _ in model.names:
            for a,b,cov,_ in edges:
                if not cov and b in model.nodes:
                    levels[b] = max(levels[b],levels[a]+1)
        for a,b,cov,_ in edges:
            if not cov and b not in model.nodes:
                levels[b] = levels[a]
        layers = [[] for _ in range(max(levels.values())+1)]
        for a in model.nodes:
            layers[levels[a]].append(a)
        items = {a:[b for src,b,cov,_ in edges if src==a and not cov and b not in model.nodes]
                 for a in model.nodes}
        width = max(sum(1+len(items[a]) for a in layer) for layer in layers)
        for a,children in items.items():
            if children:
                layers[levels[a]].extend(children)
        ax.figure.set_size_inches(max(7,min(26,2.4*width)),max(5,min(28,3.25*len(layers))))
        ax.set(xlim=(-1.05,width+.05),ylim=(-1.65*len(layers)+(.35 if any(items[a] for a in layers[-1] if a in items) else 1.1),.6))
        ax.axis('off')
        pos,boxes = {},{}
        for d,layer in enumerate(layers):
            # Keep the structural nodes on the left and their indicators in a separate row.
            parents = [a for a in layer if a in model.nodes]
            slots = sum(1+len(items[a]) for a in parents)
            offset = 0
            for parent in parents:
                children = items[parent]
                count = 1+len(children)
                left = offset*width/slots
                pos[parent] = (left,-1.65*d)
                for i,child in enumerate(children):
                    pos[child] = (left+(i+1.5)*width/slots-.5,-1.65*d-.78)
                offset += count
            for a in layer:
                x,y = pos[a]
                latent = a in model.names[model.p:]
                shape = Ellipse((x,y),.84,.4) if latent else FancyBboxPatch((x-.38,y-.14),.76,.28,boxstyle='round,pad=0.02')
                shape.set(facecolor='#e1efff' if latent else '#f2faf8',edgecolor=color,zorder=3)
                boxes[a] = ax.add_patch(shape)
                ax.text(x,y,textwrap.fill(a,9),ha='center',va='center',fontsize=8,zorder=4,parse_math=False)
        for a,b,cov,v in edges:
            x,y = pos[a]
            u,w = pos[b]
            rad = (.32 if x<=u else -.32) if cov else 0
            if not cov and y-w>1.7:
                rad = 1.5/(y-w)
            ink = '#b45309' if cov else color
            arrow = FancyArrowPatch((x,y),(u,w),patchA=boxes[a],patchB=boxes[b],
                    arrowstyle='<|-|>' if cov else '-|>',mutation_scale=11,
                    color=ink,linestyle='--' if cov else '-',connectionstyle=f'arc3,rad={rad}')
            ax.add_patch(arrow)
            points = arrow.get_path().vertices
            mid = (points[0]+2*points[1]+points[2])/4
            ax.text(*mid,f'{v:.2f}',ha='center',va='center',fontsize=8,color=ink,
                    bbox=dict(facecolor='white',edgecolor='none',pad=.6),zorder=5)
